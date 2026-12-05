import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './frontend/App';
import { applyStoredTheme } from './frontend/viewmodels/usePreferences';

applyStoredTheme();

class LabBoundary extends Component<{children:ReactNode}, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    if (this.state.failed) return <main role="alert" style={{fontFamily:'system-ui', padding:'8vw'}}><h1>El laboratorio no pudo abrirse</h1><p>Recarga la página para volver a los experimentos.</p><button onClick={()=>window.location.reload()}>Reintentar</button></main>;
    return this.props.children;
  }
}
createRoot(document.getElementById('root')!).render(<LabBoundary><App /></LabBoundary>);
