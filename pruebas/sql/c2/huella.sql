select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
  coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname))
  || ' ' || count(*) || ' c1rls=' || (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls'))
  || ' c2rls=' || coalesce((select count(*) from pg_proc where pronamespace = to_regnamespace('c2_rls'))::text, 'no')
from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace;
