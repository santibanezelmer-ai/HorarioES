-- Huella de la réplica con el mismo formato que huellas-produccion.txt (md5 de prosrc y de cada política).
select 'f '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(p.prosrc)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('private','c1_rls','c2_rls','matricula_priv','public')
union all
select 'p '||tablename||' '||policyname||' '||permissive||' '||cmd||' '||array_to_string(roles,',')||' '
       ||md5(coalesce(qual,''))||' '||md5(coalesce(with_check,''))
from pg_policies where schemaname = 'public' and tablename in ('calificaciones','cursos','schedule_slots')
order by 1;
