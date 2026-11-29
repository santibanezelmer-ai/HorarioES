# Utilidades para ejecutar SQL en la base LOCAL de pruebas (socket unix, sin TCP). Nunca producción.
# Requiere Linux, PostgreSQL 16 (servidor) instalado, el usuario del sistema "postgres" y ejecutar como root.
import subprocess, os, re, pwd
B = os.environ.get("PG_BIN", "/usr/lib/postgresql/16/bin"); D = "/var/lib/postgresql/m1b_local"
def psql(db, sql, rol=None, sub=None, jwt_role=None, rollback=True):
    pre = "\\set VERBOSITY verbose\n\\set ON_ERROR_STOP 1\nbegin;\n"
    if sub: pre += f"set local request.jwt.claim.sub = '{sub}';\n"
    if jwt_role: pre += f"set local request.jwt.claim.role = '{jwt_role}';\n"
    if rol: pre += f"set local role {rol};\n"
    body = pre + sql + ("\nrollback;\n" if rollback else "\ncommit;\n")
    p = subprocess.run(["su", "postgres", "-c", f"{B}/psql -X -q -At -h {D} -d {db}"], input=body,
                       capture_output=True, text=True)
    out = "\n".join(l for l in p.stdout.splitlines() if l.strip())
    err = p.stderr.strip()
    m = re.search(r"ERROR:\s+([0-9A-Z]{5}):\s*(.*)", err)
    return out, (m.group(1), m.group(2)) if m else None, err
def archivo(db, ruta):
    import shutil; W = "/var/lib/postgresql/w"; os.makedirs(W, exist_ok=True)
    dst = os.path.join(W, os.path.basename(ruta)); shutil.copy(ruta, dst); pw = pwd.getpwnam("postgres"); os.chown(dst, pw.pw_uid, pw.pw_gid)
    p = subprocess.run(["su", "postgres", "-c", f"{B}/psql -X -q -h {D} -d {db} -v ON_ERROR_STOP=1 -f {dst}"],
                       capture_output=True, text=True)
    m = re.search(r"ERROR:\s+(.*)", p.stderr)
    return p.returncode, (m.group(1) if m else None)
def clonar(origen, destino):
    subprocess.run(["su", "postgres", "-c", f"{B}/dropdb --if-exists -h {D} {destino} && {B}/createdb -h {D} -T {origen} {destino}"], check=True)
