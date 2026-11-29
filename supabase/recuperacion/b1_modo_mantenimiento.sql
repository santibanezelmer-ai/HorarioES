-- supabase/recuperacion/b1_modo_mantenimiento.sql   (D13, v7: única recuperación tras M1c)
-- Detiene la recepción pública sin cambiar permisos. Se aplica ANTES del Instant Rollback a R1:
-- R1 muestra el aviso y oculta el formulario; R2 también lo respeta.
update public.portal_matricula_control
   set modo = 'mantenimiento',
       mensaje = 'Las postulaciones en línea están temporalmente suspendidas. Contacta al establecimiento.',
       actualizado_en = now()
 where id = 1;
-- Para reanudar: modo = 'activo'.
