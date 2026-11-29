# Prueba estática de M1b y de la corrección de aprobar_matricula, sobre el AST de PostgreSQL.
# Uso: python -m venv .venv && .venv/bin/pip install pglast &&
#      .venv/bin/python supabase/tests/test_m1b_aprobar.py
# No ejecuta SQL ni se conecta a ninguna base.
import re, sys, pathlib
from pglast import parse_sql, parse_plpgsql
from pglast import ast as A
from pglast.stream import RawStream
from pglast.enums import ObjectType

R = pathlib.Path(__file__).resolve().parents[1]
M1A = (R / "migrations/20261201120000_fase1a_esquema.sql").read_text()
APR = (R / "migrations/20261201120050_aprobar_matricula_autorizada.sql").read_text()
M1B = (R / "migrations/20261201120100_fase1b_privacidad_matriculas.sql").read_text()
D1B = (R / "rollback/fase1b_down.sql").read_text()
DAP = (R / "rollback/aprobar_matricula_down.sql").read_text()
SRC = (R.parent / "src").rglob("*.ts*")
SRC_TENANT = "tenant.server.ts\n" + (R.parent / "src/lib/tenant.server.ts").read_text()

fails = []
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)
norm = lambda t: re.sub(r"\s+", " ", t).strip().lower()
sin_comentarios = lambda t: re.sub(r"--[^\n]*", "", t)

def funciones(src):
    out = {}
    for st in parse_sql(src):
        s = st.stmt
        if isinstance(s, A.CreateFunctionStmt):
            name = ".".join(n.sval for n in s.funcname)
            opts = {o.defname: o.arg for o in s.options}
            out[name] = dict(
                stmt=s, text=src[st.stmt_location: st.stmt_location + st.stmt_len],
                lang=opts["language"].sval, body=opts["as"][0].sval,
                definer=bool(opts.get("security") and opts["security"].boolval),
                config=[RawStream()(o) for o in s.options if o.defname == "set"],
                params=[(p.name, str(p.mode), p.defexpr is not None) for p in (s.parameters or [])])
    return out

f1a, fap, f1b = funciones(M1A), funciones(APR), funciones(M1B)

print("== M1b no repite ni modifica M1a")
check(not (set(f1a) & set(f1b)), f"M1b no redefine funciones de M1a ({sorted(set(f1a) & set(f1b)) or 'ninguna'})")
for t in ["create table if not exists public.matricula_subidas_autorizadas", "create table if not exists public.documento_accesos",
          "alter table public.matricula_documentos add column"]:
    check(t not in norm(M1B), f"M1b no contiene «{t}»")
check("m1a no está aplicada" in norm(M1B) and "registrar_documento_postulacion(uuid, text, text, text, bigint, uuid, text, text)" in M1B,
      "M1b se detiene si M1a (versión con p_origen) no está aplicada")

print("== Bucket privado y límites")
for name, src in [("M1b", M1B), ("fase1b_down", D1B), ("aprobar", APR), ("aprobar_down", DAP)]:
    check(not re.search(r"public\s*=\s*true", sin_comentarios(src), re.I), f"{name}: sin public = true (fuera de comentarios)")
upd = [s.stmt for s in parse_sql(M1B) if isinstance(s.stmt, A.UpdateStmt) and s.stmt.relation.relname == "buckets"]
check(len(upd) == 1, "M1b: una sola actualización de storage.buckets")
u = norm(RawStream()(upd[0]))
check("public = false" in u and "file_size_limit = 10485760" in u, "bucket: public = false y 10 MB")
mimes = re.findall(r"'([a-z]+/[a-z0-9.+-]+)'", u)
check(sorted(mimes) == sorted(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"]), f"bucket: MIME exactos {mimes}")
check("where id = 'matriculas'" in u, "bucket: solo matriculas")

print("== Políticas")
drop_txt = [norm(RawStream()(s.stmt)) for s in parse_sql(M1B) if isinstance(s.stmt, A.DropStmt) and s.stmt.removeType == ObjectType.OBJECT_POLICY]
for p in ["public can upload to matriculas", "staff can view matriculas files", "public can insert matricula_documentos"]:
    check(any(p in d for d in drop_txt), f"M1b elimina «{p}»")
for name, src in [("M1b", M1B), ("fase1b_down", D1B)]:
    check(not any(isinstance(s.stmt, A.CreatePolicyStmt) for s in parse_sql(src)), f"{name}: no crea políticas")
    check(not re.search(r"\bgrant\b[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b", src, re.I), f"{name}: sin GRANT a anon/authenticated/public")
check("revoke insert on public.matricula_documentos from anon" in norm(M1B), "M1b revoca INSERT de anon en matricula_documentos")
check("relrowsecurity" in M1B and "no filtra por bucket_id" in M1B and "menciona matriculas" in M1B,
      "M1b se detiene si queda RLS desactivado o una política aplicable a matriculas")

print("== Documentos legados")
updates_docs = [s.stmt for s in parse_sql(M1B) if isinstance(s.stmt, A.UpdateStmt) and s.stmt.relation.relname == "matricula_documentos" and not s.stmt.withClause]
check(len(updates_docs) == 0, "no hay UPDATE directo de matricula_documentos fuera del CTE controlado")
cte_stmts = [s.stmt for s in parse_sql(M1B) if isinstance(s.stmt, A.UpdateStmt) and s.stmt.withClause]
check(len(cte_stmts) == 1, "una sola conversión de filas existentes (UPDATE con CTE)")
cte = norm(RawStream()(cte_stmts[0]))
check("convertibles as (select * from candidatas where ruta is not null)" in cte, "solo se convierten filas con ruta válida")
check("from convertibles as c where d.id = c.id" in cte, "el UPDATE solo toca filas convertibles")
check("insert into public.matricula_documentos_url_legada" in cte, "cada conversión registra la URL original")
check(cte.count("archivo_url = null") == 1, "archivo_url solo se vacía en las filas convertidas")
dis = [m.start() for m in re.finditer(r"disable trigger proteger_documento_matricula", M1B)]
ena = [m.start() for m in re.finditer(r"enable trigger proteger_documento_matricula", M1B)]
check(len(dis) == 1 and len(ena) == 1 and dis[0] < ena[0], "el trigger de inmutabilidad se desactiva y se reactiva una vez, en orden")

rlv = norm(f1b["public.ruta_legada_valida"]["body"])
for cond, txt in [("prefijo exacto del bucket público", "left(p_url, length(v_pref)) <> v_pref"),
                  ("decodificación de %xx", "public.decodificar_porcentaje_url(v_resto)"),
                  ("colegio del documento", "public.storage_colegio_id(v_ruta) is distinct from p_colegio"),
                  ("matrícula del documento", "split_part(v_ruta, '/', 2) <> p_matricula::text"),
                  ("objeto existente en storage.objects", "from storage.objects o where o.bucket_id = 'matriculas' and o.name = v_ruta"),
                  ("ruta no usada por otro documento", "d.archivo_path = v_ruta and d.id is distinct from p_documento"),
                  ("sin query string ni fragmento", "split_part(split_part(substr(p_url, length(v_pref) + 1), '?', 1), '#', 1)")]:
    check(txt in rlv, f"ruta_legada_valida valida {cond}")

# En el trigger, archivo_url solo se vacía dentro de "if v_ruta is not null"
trig = parse_plpgsql(f1b["public.normalizar_url_legada_documento"]["text"] + ";")
def buscar_asignaciones(nodo, dentro_de_ok=False, out=None):
    out = [] if out is None else out
    if isinstance(nodo, dict):
        if "PLpgSQL_stmt_if" in nodo:
            cond = nodo["PLpgSQL_stmt_if"]["cond"]["PLpgSQL_expr"]["query"].lower()
            ok = dentro_de_ok or "v_ruta is not null" in cond
            for x in nodo["PLpgSQL_stmt_if"].get("then_body", []): buscar_asignaciones(x, ok, out)
            for k in ("elsif_list", "else_body"):
                for x in nodo["PLpgSQL_stmt_if"].get(k, []) or []: buscar_asignaciones(x, dentro_de_ok, out)
            return out
        if "PLpgSQL_stmt_assign" in nodo:
            q = nodo["PLpgSQL_stmt_assign"]["expr"]["PLpgSQL_expr"]["query"].lower()
            destino = q.split(":=", 1)[0].strip()
            if destino == "new.archivo_url": out.append((q, dentro_de_ok))
        for v in nodo.values(): buscar_asignaciones(v, dentro_de_ok, out)
    elif isinstance(nodo, list):
        for v in nodo: buscar_asignaciones(v, dentro_de_ok, out)
    return out
asig = buscar_asignaciones(trig)
check(len(asig) == 1 and asig[0][1], f"trigger: archivo_url solo se vacía si hay ruta válida {asig}")
check("insert into public.matricula_documentos_url_legada" in norm(f1b["public.normalizar_url_legada_documento"]["body"]),
      "trigger: registra la URL original antes de vaciarla")

print("== Seguridad de las funciones nuevas")
for name, f in list(f1b.items()) + list(fap.items()):
    check(any("search_path" in c and "''" in c for c in f["config"]), f"{name}: search_path vacío")
for name in f1b:
    sig = name + "("
    check(re.search(r"revoke all on function " + re.escape(name) + r"\([^)]*\) from public, anon, authenticated, service_role;", M1B) is not None,
          f"{name}: revoke a public, anon, authenticated y service_role (función interna)")

print("== aprobar_matricula")
w = fap["public.aprobar_matricula"]
check([p[0] for p in w["params"]] == ["p_matricula_id", "p_curso_id", "p_revisor_id"], "firma compatible: p_matricula_id, p_curso_id, p_revisor_id")
check(w["params"][2][2], "p_revisor_id conserva valor por defecto (opcional, como en types.ts)")
check(w["definer"], "envoltorio SECURITY DEFINER (necesita leer roles y llamar al núcleo)")
b = norm(w["body"])
for cond, txt in [("usuario autenticado", "if v_uid is null then raise exception"),
                  ("revisor no falsificable", "if p_revisor_id is not null and p_revisor_id <> v_uid then raise"),
                  ("revisor = usuario autenticado", "v_revisor := v_uid"),
                  ("service_role exige revisor", "if p_revisor_id is null then raise exception"),
                  ("bloqueo de la matrícula", "for update"),
                  ("estado aprobable", "v_estado not in ('solicitada', 'en_revision', 'observada')"),
                  ("rol en el colegio de la matrícula", "r.colegio_id = v_colegio and r.role::text in ('admin', 'direccion', 'utp')"),
                  ("superadmin = rol 'superadmin' sin colegio (regla de tenant.server.ts)", "r.colegio_id is null and r.role::text = 'superadmin'"),
                  ("curso del mismo colegio", "k.id = p_curso_id and k.colegio_id = v_colegio"),
                  ("llama al núcleo con el revisor validado", "public.aprobar_matricula_nucleo(p_matricula_id, p_curso_id, v_revisor)")]:
    check(txt in b, f"envoltorio valida {cond}")
check("is_superadmin(" not in b, "no depende de public.is_superadmin (cuerpo no verificable en el repositorio)")
check("tenant.server.ts" in SRC_TENANT and '.eq("role", "superadmin").is("colegio_id", null)' in SRC_TENANT,
      "la aplicación define superadmin igual (role superadmin y colegio_id nulo)")
# orden: todas las validaciones antes de la llamada al núcleo
pos_nucleo = b.find("aprobar_matricula_nucleo(p_matricula_id")
check(all(0 <= b.find(t) < pos_nucleo for t in ["v_uid is null", "for update", "v_estado not in", "k.colegio_id = v_colegio"]),
      "todas las validaciones ocurren antes de llamar al núcleo")
na = norm(APR)
check("revoke all on function public.aprobar_matricula(uuid, uuid, uuid) from public, anon" in na, "envoltorio: sin EXECUTE para public y anon")
check("grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to authenticated, service_role" in na, "envoltorio: EXECUTE para authenticated y service_role")
check("revoke all on function public.aprobar_matricula_nucleo(uuid, uuid, uuid) from public, anon, authenticated, service_role" in na,
      "núcleo: sin EXECUTE para ningún rol de la API")
check("otras funciones referencian aprobar_matricula" in na and "pg_get_function_result" in na and "no es el envoltorio" in na,
      "comprobaciones previas: dependencias, tipo de retorno y estado inesperado")
nd = norm(DAP)
check("to anon" not in nd and "grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to authenticated, service_role" in nd,
      "rollback: no restaura EXECUTE para anon")

print("== Llamadas del frontend a aprobar_matricula")
llamadas = []
for p in SRC:
    t = p.read_text(errors="ignore")
    for m in re.finditer(r'rpc\(\s*"aprobar_matricula"\s*,\s*\{([^}]*)\}', t):
        llamadas.append((p.name, sorted(re.findall(r"(p_[a-z_]+)\s*:", m.group(1)))))
check(len(llamadas) == 3, f"3 llamadas encontradas: {[l[0] for l in llamadas]}")
for nombre, ps in llamadas:
    check(set(ps) <= {"p_matricula_id", "p_curso_id", "p_revisor_id"}, f"{nombre}: parámetros compatibles {ps}")

print("\nRESULTADO:", "OK" if not fails else f"{len(fails)} FALLOS")
sys.exit(1 if fails else 0)
