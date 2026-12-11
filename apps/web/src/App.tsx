import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Cargando } from './components/ui';
import { SesionProvider, useSesion, type Permiso } from './lib/sesion';
import Entrar, { Restablecer } from './pages/Entrar';
import CambiarClave from './pages/CambiarClave';

const Inicio = lazy(() => import('./pages/rrhh/Inicio'));
const Empleados = lazy(() => import('./pages/rrhh/Empleados'));
const Empleado = lazy(() => import('./pages/rrhh/Empleado'));
const Marcaciones = lazy(() => import('./pages/rrhh/Marcaciones'));
const Dependencias = lazy(() => import('./pages/rrhh/Dependencias'));
const Estructura = lazy(() => import('./pages/rrhh/Estructura'));
const Usuarios = lazy(() => import('./pages/admin/Usuarios'));
const Auditoria = lazy(() => import('./pages/admin/Auditoria'));
const Empresas = lazy(() => import('./pages/plataforma/Empresas'));
const IA = lazy(() => import('./pages/plataforma/IA'));
const Marcar = lazy(() => import('./pages/portal/Marcar'));
const Agenda = lazy(() => import('./pages/portal/Agenda'));
const Perfil = lazy(() => import('./pages/Perfil'));
const MisSolicitudes = lazy(() => import('./pages/portal/Solicitudes'));
const MiExpediente = lazy(() => import('./pages/portal/MiExpediente'));
const Aprobaciones = lazy(() => import('./pages/Aprobaciones'));
const SolicitudesRRHH = lazy(() => import('./pages/rrhh/Solicitudes'));
const Procesos = lazy(() => import('./pages/rrhh/Procesos'));
const Catalogos = lazy(() => import('./pages/rrhh/Catalogos'));
const Conocimiento = lazy(() => import('./pages/rrhh/Conocimiento'));
const Atencion = lazy(() => import('./pages/rrhh/Atencion'));
const ConsultaIA = lazy(() => import('./pages/ConsultaIA'));
const Asistente = lazy(() => import('./pages/portal/Asistente'));
const Correo = lazy(() => import('./pages/plataforma/Correo'));
const Parametros = lazy(() => import('./pages/admin/Parametros'));
const Kioscos = lazy(() => import('./pages/admin/Kioscos'));
const Kiosco = lazy(() => import('./pages/Kiosco'));
const CarnetPublico = lazy(() => import('./pages/CarnetPublico'));
const Verificar = lazy(() => import('./pages/Verificar'));
const MiCarnet = lazy(() => import('./pages/portal/MiCarnet'));
const MisPagos = lazy(() => import('./pages/portal/MisPagos'));
const Planillas = lazy(() => import('./pages/planilla/Planillas'));
const PlanillaDetalle = lazy(() => import('./pages/planilla/Planilla'));
const Entidades = lazy(() => import('./pages/planilla/Entidades'));
const DescuentosPlanilla = lazy(() => import('./pages/planilla/Descuentos'));
const ConfiguracionPlanilla = lazy(() => import('./pages/planilla/Configuracion'));
const Modelos = lazy(() => import('./pages/documentos/Modelos'));
const PagosPendientes = lazy(() => import('./pages/planilla/Pagos'));
const Visitas = lazy(() => import('./pages/recepcion/Visitas'));
const PanelVisitas = lazy(() => import('./pages/recepcion/PanelVisitas'));
const EliminarVisitas = lazy(() => import('./pages/recepcion/EliminarVisitas'));
const Desempeno = lazy(() => import('./pages/rrhh/Desempeno'));
const MisEvaluaciones = lazy(() => import('./pages/portal/MisEvaluaciones'));
const SuperUsuarios = lazy(() => import('./pages/plataforma/Usuarios'));

function Requiere({ permiso, children }: { permiso: Permiso | Permiso[]; children: React.ReactNode }) {
  const { puede } = useSesion();
  return (Array.isArray(permiso) ? permiso.some(puede) : puede(permiso)) ? <>{children}</> : <Navigate to="/" replace />;
}

function Rutas() {
  const { yo, cargando, puede } = useSesion();
  if (cargando) return <Cargando />;
  if (window.location.pathname === '/restablecer') return <Restablecer />;
  // El kiosco no usa sesión de usuario: el equipo se identifica con su código
  if (window.location.pathname.startsWith('/kiosco')) return <Suspense fallback={<Cargando />}><Kiosco /></Suspense>;
  // Página pública del QR del carné (evaluación de la atención)
  if (window.location.pathname.startsWith('/e/')) return <Suspense fallback={<Cargando />}><CarnetPublico /></Suspense>;
  // Verificación pública de documentos firmados (código QR)
  if (window.location.pathname.startsWith('/v/')) return <Suspense fallback={<Cargando />}><Verificar /></Suspense>;
  if (!yo) return <Entrar />;
  if (yo.debe_cambiar) return <CambiarClave obligatorio />;
  const inicio = puede('plataforma') ? '/plataforma/empresas' : puede('empleados.ver') ? '/rrhh' : '/portal/marcar';
  return (
    <Suspense fallback={<Cargando />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to={inicio} replace />} />
          <Route path="rrhh" element={<Requiere permiso="empleados.ver"><Inicio /></Requiere>} />
          <Route path="rrhh/empleados" element={<Requiere permiso="empleados.ver"><Empleados /></Requiere>} />
          <Route path="rrhh/empleados/:id" element={<Requiere permiso="empleados.ver"><Empleado /></Requiere>} />
          <Route path="rrhh/marcaciones" element={<Requiere permiso="marcaciones.ver"><Marcaciones /></Requiere>} />
          <Route path="rrhh/dependencias" element={<Requiere permiso="empleados.ver"><Dependencias /></Requiere>} />
          <Route path="rrhh/estructura" element={<Requiere permiso="estructura.gestionar"><Estructura /></Requiere>} />
          <Route path="admin/usuarios" element={<Requiere permiso="usuarios.gestionar"><Usuarios /></Requiere>} />
          <Route path="admin/auditoria" element={<Requiere permiso="auditoria.ver"><Auditoria /></Requiere>} />
          <Route path="plataforma/empresas" element={<Requiere permiso="plataforma"><Empresas /></Requiere>} />
          <Route path="plataforma/ia" element={<Requiere permiso="plataforma"><IA /></Requiere>} />
          <Route path="portal/marcar" element={<Requiere permiso="portal"><Marcar /></Requiere>} />
          <Route path="portal/agenda" element={<Requiere permiso="portal"><Agenda /></Requiere>} />
          <Route path="portal/solicitudes" element={<Requiere permiso="portal"><MisSolicitudes /></Requiere>} />
          <Route path="portal/expediente" element={<Requiere permiso="portal"><MiExpediente /></Requiere>} />
          <Route path="aprobaciones" element={<Aprobaciones />} />
          <Route path="rrhh/solicitudes" element={<Requiere permiso="solicitudes.ver"><SolicitudesRRHH /></Requiere>} />
          <Route path="rrhh/procesos" element={<Requiere permiso="procesos.gestionar"><Procesos /></Requiere>} />
          <Route path="rrhh/catalogos" element={<Requiere permiso="estructura.gestionar"><Catalogos /></Requiere>} />
          <Route path="rrhh/conocimiento" element={<Requiere permiso="procesos.gestionar"><Conocimiento /></Requiere>} />
          <Route path="rrhh/atencion" element={<Requiere permiso="chat.atender"><Atencion /></Requiere>} />
          <Route path="rrhh/consulta" element={<Requiere permiso="ia.consultar"><ConsultaIA /></Requiere>} />
          <Route path="portal/asistente" element={<Requiere permiso="portal"><Asistente /></Requiere>} />
          <Route path="plataforma/correo" element={<Requiere permiso="plataforma"><Correo /></Requiere>} />
          <Route path="portal/carnet" element={<Requiere permiso="portal"><MiCarnet /></Requiere>} />
          <Route path="portal/pagos" element={<Requiere permiso="portal"><MisPagos /></Requiere>} />
          <Route path="planilla/planillas" element={<Requiere permiso="planilla.ver"><Planillas /></Requiere>} />
          <Route path="planilla/planillas/:id" element={<Requiere permiso="planilla.ver"><PlanillaDetalle /></Requiere>} />
          <Route path="planilla/descuentos" element={<Requiere permiso="planilla.ver"><DescuentosPlanilla /></Requiere>} />
          <Route path="planilla/pagos" element={<Requiere permiso="planilla.ver"><PagosPendientes /></Requiere>} />
          <Route path="planilla/entidades" element={<Requiere permiso="planilla.ver"><Entidades /></Requiere>} />
          <Route path="planilla/configuracion" element={<Requiere permiso="planilla.ver"><ConfiguracionPlanilla /></Requiere>} />
          <Route path="documentos/modelos" element={<Requiere permiso="documentos.gestionar"><Modelos /></Requiere>} />
          <Route path="recepcion/visitas" element={<Requiere permiso="visitas.registrar"><Visitas /></Requiere>} />
          <Route path="recepcion/panel" element={<Requiere permiso="visitas.administrar"><PanelVisitas /></Requiere>} />
          <Route path="recepcion/eliminar" element={<Requiere permiso="visitas.administrar"><EliminarVisitas /></Requiere>} />
          <Route path="rrhh/desempeno" element={<Requiere permiso={['desempeno.gestionar', 'desempeno.evaluar']}><Desempeno /></Requiere>} />
          <Route path="portal/evaluaciones" element={<Requiere permiso="portal"><MisEvaluaciones /></Requiere>} />
          <Route path="plataforma/usuarios" element={<Requiere permiso="plataforma"><SuperUsuarios /></Requiere>} />
          <Route path="admin/kioscos" element={<Requiere permiso="estructura.gestionar"><Kioscos /></Requiere>} />
          <Route path="admin/parametros" element={<Requiere permiso="empresa.config"><Parametros /></Requiere>} />
          <Route path="perfil" element={<Perfil />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <SesionProvider>
      <BrowserRouter><Rutas /></BrowserRouter>
    </SesionProvider>
  );
}
