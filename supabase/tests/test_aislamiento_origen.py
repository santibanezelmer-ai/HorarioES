# Prueba estática de aislamiento entre circuitos (público / secretaría) sobre el AST de PostgreSQL.
# Uso: python -m venv .venv && .venv/bin/pip install pglast && .venv/bin/python supabase/tests/test_aislamiento_origen.py supabase/migrations/20261201120000_fase1a_esquema.sql supabase/rollback/fase1a_down.sql
# No ejecuta SQL ni se conecta a ninguna base.
import sys, json, re
from pglast import parse_sql, parse_plpgsql
from pglast.ast import CreateFunctionStmt, DoStmt, DropStmt
from pglast.stream import RawStream
from pglast import ast as A
from pglast.visitors import Visitor

M1A, DOWN = sys.argv[1], sys.argv[2]
src = open(M1A).read()
fails = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: fails.append(msg)

def typname(t):
    n = [x.sval for x in t.names if x.sval != 'pg_catalog']
    m = {'int4':'integer','int8':'bigint','bool':'boolean','varchar':'character varying'}
    return m.get(n[-1], n[-1]) + ('[]' * len(t.arrayBounds or []))

funcs = {}
for st in parse_sql(src):
    s = st.stmt
    if isinstance(s, CreateFunctionStmt):
        name = '.'.join(n.sval for n in s.funcname)
        args = [p for p in (s.parameters or []) if str(p.mode) in ('i', 'd', 'b', 'v')]
        sig = f"{name}({', '.join(typname(p.argType) for p in args)})"
        lang = [o.arg.sval for o in s.options if o.defname == 'language'][0]
        body = [o.arg for o in s.options if o.defname == 'as'][0][0].sval
        text = src[st.stmt_location: st.stmt_location + st.stmt_len]
        funcs[name] = dict(sig=sig, lang=lang, body=body, text=text, params=[p.name for p in args])

# Collect SQL statements inside each body
def sql_statements(f):
    if f['lang'] == 'sql':
        return [x.stmt for x in parse_sql(f['body'])]
    out = []
    tree = parse_plpgsql(f['text'] + ';')
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == 'PLpgSQL_expr' and isinstance(v, dict) and 'query' in v:
                    q = v['query']
                    try:
                        for x in parse_sql(q): out.append(x.stmt)
                    except Exception:
                        pass
                walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(tree)
    return out

class Targets(Visitor):
    def __init__(self): self.rels=set(); self.cols=[]
    def visit_RangeVar(self, ancestors, node): self.rels.add(node.relname)
    def visit_A_Expr(self, ancestors, node):
        l, r = node.lexpr, node.rexpr
        def cr(x):
            return '.'.join(f.sval for f in x.fields if hasattr(f,'sval')) if isinstance(x, A.ColumnRef) else None
        self.cols.append((cr(l), node.name[0].sval if node.name else None, cr(r), RawStream()(node)))

AUT = 'matricula_subidas_autorizadas'
def origin_filters(f):
    res = []
    for stmt in sql_statements(f):
        v = Targets(); v(stmt)
        if AUT not in v.rels: continue
        exprs = [c for c in v.cols]
        has_ticket = any(e[0] and e[0].endswith('ticket_hash') for e in exprs)
        has_origen = any((e[0] and e[0].endswith('origen')) or (e[2] and e[2].endswith('origen')) for e in exprs)
        res.append((type(stmt).__name__, has_ticket, has_origen, [e[3] for e in exprs if (e[0] or '').endswith('origen') or (e[2] or '').endswith('origen')]))
    return res

print('== 1. Las tres funciones exigen p_origen')
for name in ['public.registrar_documento_postulacion','public.anular_subida_postulacion','public.liberar_subida_postulacion']:
    f = funcs[name]
    check('p_origen' in f['params'], f'{name}: parámetro p_origen presente')
    filt = origin_filters(f)
    by_ticket = [x for x in filt if x[1]]
    check(len(by_ticket) >= 1, f'{name}: accede a la autorización por ticket ({len(by_ticket)} sentencia/s)')
    for kind, t, o, e in by_ticket:
        check(o and any('p_origen' in x for x in e), f'{name}: {kind} por ticket filtra origen = p_origen -> {e}')
    norm = re.sub(r'\s+', ' ', f['body'])
    check("p_origen not in ('postulacion_publica','secretaria')" in norm or "p_origen in ('postulacion_publica','secretaria')" in norm,
          f'{name}: valida que p_origen sea un valor permitido')

print('== 2. Toda función que accede a autorizaciones por ticket filtra por origen')
for name, f in sorted(funcs.items()):
    for kind, t, o, e in origin_filters(f):
        if t:
            check(o, f'{name}: {kind} por ticket_hash incluye condición de origen {e}')

print('== 3. Reservas: cada circuito fija su origen literal')
for name, lit in [('public.reservar_subidas_postulacion',"'postulacion_publica'"),('public.reservar_subidas_secretaria',"'secretaria'")]:
    norm = re.sub(r'\s+', ' ', funcs[name]['body'])
    check(f"s.origen = {lit}" in norm, f'{name}: s.origen = {lit}')

print('== 4. Inserciones fijan el origen explícitamente')
for name, lit in [('public.crear_postulacion_publica',"'postulacion_publica'"),('public.emitir_subida_secretaria',"'secretaria'")]:
    norm = re.sub(r'\s+', ' ', funcs[name]['body'])
    check(re.search(r'insert into public\.matricula_subidas_autorizadas \([^)]*\borigen\b', norm) is not None and lit in norm,
          f'{name}: INSERT incluye la columna origen con {lit}')

print('== 5. Firmas: permisos y rollback coinciden con las funciones creadas')
priv = re.findall(r"'(public\.[a-z_]+\([^']*\))'", src)
sigs = {f['sig'] for f in funcs.values()}
for p in priv:
    check(p in sigs, f'privilegios: {p} existe')
down = open(DOWN).read()
for d in re.findall(r'drop function if exists (public\.[a-z_]+\([^)]*\))', down):
    check(d in sigs, f'rollback: {d} existe')
for name in ['public.registrar_documento_postulacion','public.anular_subida_postulacion','public.liberar_subida_postulacion']:
    check(funcs[name]['sig'] in priv, f'{funcs[name]["sig"]} tiene revoke/grant')
    check(funcs[name]['sig'] in down, f'{funcs[name]["sig"]} está en el rollback')

print('== 6. Ninguna concesión a anon o authenticated sobre las funciones')
check(not re.search(r'grant execute on function [^;]* to [^;]*\b(anon|authenticated|public)\b', src), 'sin GRANT EXECUTE a anon/authenticated/public')

print('== 7. Cobertura de permisos y rollback')
from pglast.ast import CreateTrigStmt
trig = {'.'.join(n.sval for n in st.stmt.funcname) for st in parse_sql(src) if isinstance(st.stmt, CreateTrigStmt)}
revocadas = set(re.findall(r"revoke all on function (public\.[a-z_]+\([^)]*\)) from", src))
dropped = set(re.findall(r'drop function if exists (public\.[a-z_]+\([^)]*\))', down))
CONSERVADAS = {'public.storage_colegio_id(text)'}   # la usa una restricción de matricula_documentos
for name, f in sorted(funcs.items()):
    if name in trig:
        check(f['sig'] in revocadas, f"{f['sig']}: función de trigger con revoke explícito")
        continue
    check(f['sig'] in priv, f"{f['sig']}: en la lista de revoke/grant")
    if f['sig'] not in CONSERVADAS:
        check(f['sig'] in dropped, f"{f['sig']}: eliminada por el rollback")

print('\nRESULTADO:', 'OK' if not fails else f'{len(fails)} FALLOS')
sys.exit(1 if fails else 0)
