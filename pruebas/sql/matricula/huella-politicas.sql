-- Huella de las políticas de las tablas de matrícula (mismo formato que la consulta a producción)
select tablename||' '||count(*)||' '||md5(string_agg(policyname||'|'||permissive||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by policyname))
from pg_policies where schemaname='public' and tablename in ('matriculas','matricula_correcciones','matricula_aprobadores') group by tablename order by 1;
