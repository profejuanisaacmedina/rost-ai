import { useState } from 'react';
import Marcar from './pages/Marcar';
import Admin from './pages/Admin';

export default function App() {
  const [ruta, setRuta] = useState(() => (location.hash === '#rrhh' ? 'rrhh' : 'marcar'));
  const ir = (r) => { setRuta(r); location.hash = r === 'rrhh' ? 'rrhh' : ''; };
  return (
    <div className="app">
      <header>
        <div className="marca"><img src="/icono.svg" alt="" /><span>Rost-AI</span></div>
        <nav>
          <button className={ruta === 'marcar' ? 'activo' : ''} onClick={() => ir('marcar')}>Marcar</button>
          <button className={ruta === 'rrhh' ? 'activo' : ''} onClick={() => ir('rrhh')}>RRHH</button>
        </nav>
      </header>
      <main>{ruta === 'marcar' ? <Marcar /> : <Admin />}</main>
      <footer>Rost-AI · demo · los datos faciales se guardan como vectores, no como fotos</footer>
    </div>
  );
}
