import { useCallback, useEffect, useMemo, useState } from 'react';
import { createApi, probeServer, type Api, type PublicUser, type QuotaStatus, type ServerProbe } from '../api';

/** ViewModel de conexión y sesión (RF-26, RF-27). Detecta el servidor v2 una vez; sin servidor la app sigue en modo v1. */
export function useServer() {
  const api = useMemo<Api>(() => createApi(), []);
  const [probe, setProbe] = useState<ServerProbe | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);

  const refresh = useCallback(async () => {
    const p = await probeServer();
    setProbe(p);
    if (p.online) { setUser(p.config.usuario); setQuota(p.config.cuota); }
    return p;
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  return {
    api, probe, online: probe?.online === true, checking: probe === null,
    config: probe?.online ? probe.config : null, health: probe?.online ? probe.health : null,
    user, setUser, quota, setQuota, refresh,
  };
}
export type ServerVM = ReturnType<typeof useServer>;
