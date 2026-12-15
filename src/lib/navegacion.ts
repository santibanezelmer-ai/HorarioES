// Navegación institucional por audiencia (Inicio · Mi aula · Gestión escolar · Apoyo y recursos ·
// Sistema). Es SOLO presentación: cada enlace apunta a un módulo y sub-ítem de MODULES
// (src/lib/roles.ts) y su visibilidad se calcula con las mismas reglas que antes
// (canAccessModule + roles del sub-ítem). No se agregan rutas ni permisos.
// Las áreas aún sin módulo (calendario, mensajes, tareas, reuniones, formularios, biblioteca,
// documentos, inventario) no generan enlaces: se incorporarán en sus fases con datos reales.
import type { LucideIcon } from "lucide-react";
import {
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  Newspaper,
  NotebookPen,
  Puzzle,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  MODULES,
  canAccessModule,
  isPlatformOnly,
  type AppRole,
  type ModuleDef,
  type ModuleId,
} from "@/lib/roles";

export type GrupoNavId = "inicio" | "mi-aula" | "gestion" | "apoyo" | "sistema";

export interface HijoNav {
  to: string;
  label: string;
}

export interface EntradaNav {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Módulo de MODULES que define los permisos. */
  modulo: ModuleId;
  /** Enlace directo (sin hijos). */
  to?: string;
  /** Sub-navegación (cada hijo hereda la regla del sub-ítem de MODULES). */
  hijos?: HijoNav[];
  /** Etiqueta discreta (p. ej. "Privado" para PIE). */
  insignia?: string;
}

export interface GrupoNav {
  id: GrupoNavId;
  label: string;
  entradas: EntradaNav[];
}

export const NAVEGACION: GrupoNav[] = [
  {
    id: "inicio",
    label: "Inicio",
    entradas: [
      {
        id: "dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        modulo: "dashboard",
        to: "/dashboard",
      },
      {
        id: "intranet",
        label: "Portal familias",
        icon: Newspaper,
        modulo: "intranet",
        to: "/intranet",
      },
    ],
  },
  {
    id: "mi-aula",
    label: "Mi aula",
    entradas: [
      {
        id: "mi-horario",
        label: "Mi horario",
        icon: CalendarClock,
        modulo: "mi-trabajo",
        to: "/mis-clases",
      },
      {
        id: "mis-cursos",
        label: "Mis cursos",
        icon: Users,
        modulo: "mi-trabajo",
        to: "/mis-cursos",
      },
      {
        id: "asistencia",
        label: "Asistencia",
        icon: ClipboardCheck,
        modulo: "mi-trabajo",
        to: "/asistencia",
      },
      {
        id: "libro-clases",
        label: "Libro de clases",
        icon: BookOpen,
        modulo: "mi-trabajo",
        to: "/libro-clases",
      },
      {
        id: "calificaciones",
        label: "Calificaciones",
        icon: Award,
        modulo: "mi-trabajo",
        to: "/calificaciones",
      },
      {
        id: "informes-notas",
        label: "Informes de notas",
        icon: FileText,
        modulo: "mi-trabajo",
        to: "/informes-notas",
      },
      {
        id: "actas-anuales",
        label: "Actas anuales",
        icon: ScrollText,
        modulo: "mi-trabajo",
        to: "/actas-anuales",
      },
      {
        id: "mis-resumenes",
        label: "Mis resúmenes",
        icon: FileText,
        modulo: "mi-trabajo",
        to: "/mis-resumenes",
      },
      {
        id: "planificaciones",
        label: "Planificaciones",
        icon: NotebookPen,
        modulo: "curriculum",
        to: "/planificaciones",
      },
    ],
  },
  {
    id: "gestion",
    label: "Gestión escolar",
    entradas: [
      {
        id: "academico",
        label: "Académico",
        icon: GraduationCap,
        modulo: "academico",
        hijos: [
          { to: "/academico", label: "Resumen académico" },
          { to: "/estudiantes", label: "Estudiantes" },
          { to: "/cursos", label: "Cursos" },
          { to: "/asignaturas", label: "Asignaturas" },
          { to: "/docentes", label: "Docentes" },
          { to: "/contratos", label: "Contratos docentes" },
          { to: "/reemplazos", label: "Reemplazos" },
        ],
      },
      {
        id: "matricula",
        label: "Matrícula",
        icon: ClipboardList,
        modulo: "academico",
        to: "/matricula",
      },
      {
        id: "horarios",
        label: "Horarios",
        icon: CalendarRange,
        modulo: "horarios",
        hijos: [
          { to: "/horarios", label: "Ver horarios" },
          { to: "/generar-horarios", label: "Generar horarios" },
          { to: "/conflictos", label: "Conflictos" },
          { to: "/bloques", label: "Bloques horarios" },
          { to: "/espacios", label: "Espacios" },
        ],
      },
      {
        id: "inspectoria",
        label: "Inspectoría",
        icon: ShieldCheck,
        modulo: "inspectoria",
        hijos: [
          { to: "/inspectoria", label: "Panel general" },
          { to: "/inspectoria/atrasos", label: "Atrasos y retiros" },
        ],
      },
      {
        id: "convivencia",
        label: "Anotaciones y convivencia",
        icon: HeartHandshake,
        modulo: "convivencia",
        to: "/convivencia",
      },
    ],
  },
  {
    id: "apoyo",
    label: "Apoyo y recursos",
    entradas: [
      { id: "pie", label: "PIE", icon: Puzzle, modulo: "pie", to: "/pie", insignia: "Privado" },
      {
        id: "curriculum",
        label: "Currículum",
        icon: BookMarked,
        modulo: "curriculum",
        hijos: [
          { to: "/curriculum/unidades", label: "Objetivos de aprendizaje" },
          { to: "/curriculum/cobertura", label: "Cobertura curricular" },
        ],
      },
    ],
  },
  {
    id: "sistema",
    label: "Sistema",
    entradas: [
      {
        id: "analitica",
        label: "Analítica",
        icon: BarChart3,
        modulo: "analitica",
        hijos: [
          { to: "/direccion", label: "Panel Dirección" },
          { to: "/estadisticas", label: "Estadísticas generales" },
        ],
      },
      {
        id: "administracion",
        label: "Administración",
        icon: Settings,
        modulo: "admin",
        hijos: [
          { to: "/ajustes", label: "Ajustes y usuarios" },
          { to: "/configuracion", label: "Configuración institucional" },
          { to: "/importar", label: "Importar datos" },
        ],
      },
      {
        id: "auditoria",
        label: "Auditoría",
        icon: ScrollText,
        modulo: "admin",
        to: "/admin/auditoria",
      },
      {
        id: "plataforma",
        label: "Plataforma",
        icon: Building2,
        modulo: "plataforma",
        to: "/superadmin",
      },
    ],
  },
];

const moduloPorId = new Map<ModuleId, ModuleDef>(MODULES.map((m) => [m.id, m]));

/** Misma regla que aplicaba el menú anterior a cada sub-ítem. */
function subItemPermitido(roles: AppRole[], it: NonNullable<ModuleDef["items"]>[number]): boolean {
  return (
    !it.roles ||
    (roles.includes("superadmin") && !isPlatformOnly(roles)) ||
    it.roles.some((r) => roles.includes(r))
  );
}

/** ¿Puede el usuario usar esta ruta según MODULES? Rutas "Pronto" nunca se muestran. */
export function puedeVerRuta(roles: AppRole[], modulo: ModuleId, to: string): boolean {
  const mod = moduloPorId.get(modulo);
  if (!mod || mod.comingSoon || !canAccessModule(roles, mod)) return false;
  if (mod.to === to && !mod.items?.some((i) => i.to === to)) return true;
  const item = mod.items?.find((i) => i.to === to);
  if (!item) return false;
  return !item.comingSoon && subItemPermitido(roles, item);
}

export interface EntradaVisible extends Omit<EntradaNav, "hijos"> {
  hijos?: HijoNav[];
}
export interface GrupoVisible {
  id: GrupoNavId;
  label: string;
  entradas: EntradaVisible[];
}

const ROLES_PERSONAL: AppRole[] = [
  "superadmin",
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "docente",
  "editor",
  "viewer",
];

/** Familia: solo rol apoderado, sin ningún rol de personal. */
export function esFamilia(roles: AppRole[]): boolean {
  return roles.includes("apoderado") && !roles.some((r) => ROLES_PERSONAL.includes(r));
}

/**
 * Navegación filtrada por los permisos reales del usuario.
 * Única diferencia con el menú anterior: las familias no ven «Dashboard», porque /dashboard
 * las redirige a /intranet (el permiso y la redirección no cambian).
 */
export function navegacionVisible(roles: AppRole[]): GrupoVisible[] {
  const familia = esFamilia(roles);
  return NAVEGACION.map((g) => ({
    id: g.id,
    label: g.label,
    entradas: g.entradas
      .filter((e) => !(familia && e.id === "dashboard"))
      .map((e): EntradaVisible | null => {
        if (e.hijos) {
          const hijos = e.hijos.filter((h) => puedeVerRuta(roles, e.modulo, h.to));
          return hijos.length > 0 ? { ...e, hijos } : null;
        }
        return e.to && puedeVerRuta(roles, e.modulo, e.to) ? e : null;
      })
      .filter((e): e is EntradaVisible => e !== null),
  })).filter((g) => g.entradas.length > 0);
}

/** Todas las rutas enlazables visibles (para búsqueda y pruebas). */
export function rutasVisibles(
  roles: AppRole[],
): Array<{ to: string; label: string; grupo: string; seccion?: string }> {
  const out: Array<{ to: string; label: string; grupo: string; seccion?: string }> = [];
  for (const g of navegacionVisible(roles)) {
    for (const e of g.entradas) {
      if (e.hijos)
        for (const h of e.hijos)
          out.push({ to: h.to, label: h.label, grupo: g.label, seccion: e.label });
      else if (e.to) out.push({ to: e.to, label: e.label, grupo: g.label });
    }
  }
  return out;
}

export const rutaActiva = (pathname: string, to: string) =>
  pathname === to || pathname.startsWith(to + "/");

/**
 * Ubicación de la ruta actual para la cabecera y las migas de pan: grupo, sección y página.
 * Usa la coincidencia más específica (p. ej. /matricula/123 → Matrícula).
 */
export function ubicacionActual(
  pathname: string,
): { grupo: string; seccion?: string; pagina: string; icon: LucideIcon } | null {
  let mejor: {
    largo: number;
    grupo: string;
    seccion?: string;
    pagina: string;
    icon: LucideIcon;
  } | null = null;
  for (const g of NAVEGACION) {
    for (const e of g.entradas) {
      const candidatos = e.hijos
        ? e.hijos.map((h) => ({ to: h.to, pagina: h.label, seccion: e.label }))
        : e.to
          ? [{ to: e.to, pagina: e.label, seccion: undefined }]
          : [];
      for (const c of candidatos) {
        if (rutaActiva(pathname, c.to) && (!mejor || c.to.length > mejor.largo)) {
          mejor = {
            largo: c.to.length,
            grupo: g.label,
            seccion: c.seccion,
            pagina: c.pagina,
            icon: e.icon,
          };
        }
      }
    }
  }
  if (!mejor) return null;
  const { largo: _l, ...resto } = mejor;
  return resto;
}

/** Normaliza para búsqueda: minúsculas y sin tildes. */
const normalizar = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/**
 * Relevancia de una ruta para el buscador global (0 = se descarta). Prioriza coincidencia
 * exacta del nombre, luego prefijo, inicio de palabra, contenido y por último la sección o
 * el grupo. No hay coincidencias difusas por letras sueltas.
 */
export function puntuarBusqueda(
  ruta: { label: string; seccion?: string; grupo: string },
  consulta: string,
): number {
  const q = normalizar(consulta);
  if (!q) return 1;
  const label = normalizar(ruta.label);
  const contexto = normalizar(`${ruta.seccion ?? ""} ${ruta.grupo}`);
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 60;
  if (label.includes(q)) return 40;
  if (contexto.split(/\s+/).some((w) => w.startsWith(q))) return 20;
  return 0;
}
