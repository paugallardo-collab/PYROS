import { useCallback, useEffect, useState } from 'react';
import { ApiError, type Item, type Metrics, type Quota, type Thresholds } from '../api';
import { downloadText } from './useScientistChat';
import type { ServerVM } from './useServer';

const message = (e: unknown, fallback: string) => e instanceof ApiError ? e.message : fallback;

/** ViewModel de la cuenta (RF-26) y del panel de administración (RF-27). */
export function useAccount(server: ServerVM) {
  const {api, user, setUser} = server;
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState<{cuota: Quota; umbrales: Thresholds; metricas: Metrics} | null>(null);

  const loadItems = useCallback(async () => {
    try { setItems((await api.listItems()).elementos); } catch (e) { setStatus(message(e, 'No se pudieron cargar tus elementos.')); }
  }, [api]);
  const loadAdmin = useCallback(async () => {
    try {
      const [ajustes, metricas] = await Promise.all([api.adminSettings(), api.metrics()]);
      setAdmin({...ajustes, metricas});
    } catch (e) { setStatus(message(e, 'No se pudo abrir el panel de administración.')); }
  }, [api]);
  useEffect(() => { if (user) void loadItems(); else setItems([]); }, [user, loadItems]);
  useEffect(() => { if (user?.role === 'admin') void loadAdmin(); else setAdmin(null); }, [user, loadAdmin]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(true); setStatus(label);
    try { await fn(); } catch (e) { setStatus(message(e, 'No se pudo completar la acción.')); } finally { setBusy(false); }
  }
  return {
    user, items, status, busy, admin,
    login: (credential: string) => run('Verificando tu identidad con Google…', async () => {
      setUser((await api.loginGoogle(credential)).usuario); await server.refresh(); setStatus('Sesión iniciada.');
    }),
    logout: () => run('Cerrando sesión…', async () => { await api.logout(); setUser(null); await server.refresh(); setStatus('Sesión cerrada.'); }),
    acceptConsent: () => run('Guardando tu consentimiento…', async () => { setUser((await api.consent()).usuario); setStatus('Aviso aceptado: ya puedes guardar en el servidor.'); }),
    removeItem: (id: string) => run('Borrando el elemento…', async () => { await api.deleteItem(id); await loadItems(); setStatus('Elemento borrado.'); }),
    exportData: () => run('Preparando la exportación…', async () => {
      downloadText('pyros-mis-datos.json', JSON.stringify(await api.exportData(), null, 2), 'application/json');
      setStatus('Exportación descargada.');
    }),
    deleteAccount: () => run('Borrando tu cuenta y todos tus datos…', async () => {
      await api.deleteAccount(); setUser(null); await server.refresh(); setStatus('Cuenta borrada con todos sus datos.');
    }),
    saveAdmin: (input: {cuota?: Quota; umbrales?: Thresholds}) => run('Guardando ajustes…', async () => {
      await api.saveAdminSettings(input); await loadAdmin(); await server.refresh(); setStatus('Ajustes guardados.');
    }),
  };
}
