-- md5(prosrc) de cada función de la réplica, con la misma firma que huellas-produccion.txt
select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(p.prosrc)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('matricula_priv','c1_rls','private','public')
order by 1;
