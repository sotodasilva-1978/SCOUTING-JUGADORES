import { useState, useMemo, lazy, Suspense, useRef, useCallback } from 'react';
import type { CSSProperties } from 'react';
import { Sidebar } from './components/Sidebar';
import { LoginPage } from './components/LoginPage';
import { Plus, Loader2, ArrowLeft } from 'lucide-react';

const Dashboard = lazy(() => import('./components/Dashboard').then(m => ({ default: m.Dashboard })));
const PlayerList = lazy(() => import('./components/PlayerList').then(m => ({ default: m.PlayerList })));
const ClubList = lazy(() => import('./components/ClubList').then(m => ({ default: m.ClubList })));
const ClubDetail = lazy(() => import('./components/ClubDetail').then(m => ({ default: m.ClubDetail })));
const PlayerDetail = lazy(() => import('./components/PlayerDetail').then(m => ({ default: m.PlayerDetail })));
const QuickAddModal = lazy(() => import('./components/QuickAddModal').then(m => ({ default: m.QuickAddModal })));
const MatchList = lazy(() => import('./components/MatchList').then(m => ({ default: m.MatchList })));
const MatchDetail = lazy(() => import('./components/MatchDetail').then(m => ({ default: m.MatchDetail })));
const NewMatchModal = lazy(() => import('./components/NewMatchModal').then(m => ({ default: m.NewMatchModal })));
const LinkPlayerModal = lazy(() => import('./components/LinkPlayerModal').then(m => ({ default: m.LinkPlayerModal })));
const ReportList = lazy(() => import('./components/ReportList').then(m => ({ default: m.ReportList })));
const ReportForm = lazy(() => import('./components/ReportForm').then(m => ({ default: m.ReportForm })));
const SettingsPanel = lazy(() => import('./components/SettingsPanel').then(m => ({ default: m.SettingsPanel })));
const PlatformAdmin = lazy(() => import('./components/PlatformAdmin').then(m => ({ default: m.PlatformAdmin })));
const Comparativas = lazy(() => import('./components/Comparativas').then(m => ({ default: m.Comparativas })));
const MyBestTeam = lazy(() => import('./components/MyBestTeam').then(m => ({ default: m.MyBestTeam })));
import { Player, Match, Report, Video, HistoryLog, Profile, UserRole, Client } from './types';
import { supabase, signOut, getProfile } from './lib/supabase';
import { findOrCreateClub } from './lib/clubs';
import { catalogClubNames } from './lib/clubNames';
import { getOwnClubNames, type PlayerOwnership } from './lib/ownPlayers';
import type { PlayerListViewState } from './components/PlayerList';
import { getTrainerCategories } from './lib/trainerCategories';
import { fetchVisibleClubNames } from './lib/clubVisibility';
import { recordActivity, recordFirstPlayerOpen } from './lib/activity';
import { computeAge, calculateCategory, isF11Category, isF8Category, parseDictatedList } from './lib/utils';
import {
  applyClubModelToPlayer,
  ClubModelWeights,
  DEFAULT_CLUB_MODEL_WEIGHTS,
  mapRatingWeightsToClubModel,
} from './lib/clubModel';
import { useEffect } from 'react';
import type { MatchFormData } from './components/NewMatchModal';
import type { MatchAnalysis } from './lib/matchAnalysis';
import { saveMatchAnalysis } from './lib/saveMatchAnalysis';
import { isLaPreferenteSyncDue } from './lib/lapreferente';
import { syncDueLaPreferentePlayers } from './lib/lapreferenteSync';
import { isFutgalSyncDue } from './lib/futgal';
import { syncDueFutgalPlayers } from './lib/futgalSync';

const isValidUUID = (str: string) => {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
};

const getReportDay = (value?: string | null) => (value || '').split('T')[0];

const hasTextValue = (value?: string | null) => Boolean(value && value.trim());

const getReportTimestamp = (report: Report) => new Date(report.report_date || report.created_at || 0).getTime();

const isMinimalReport = (report: Report) => {
  const secondaryTexts = [
    report.tactical_comment,
    report.physical_comment,
    report.mental_comment,
    report.key_actions,
    report.doubts,
    report.next_step,
    report.match_context,
    report.position_played,
    report.observer_role,
  ];
  const hasSecondaryContent = secondaryTexts.some(hasTextValue);
  const hasCollections = (report.strengths?.length || 0) > 0
    || (report.weaknesses?.length || 0) > 0
    || (report.custom_ratings?.length || 0) > 0;
  const hasRatings = Object.entries(report).some(([key, value]) => key.startsWith('rating_') && Number(value) > 0);

  return !report.match_id && !hasSecondaryContent && !hasCollections && !hasRatings;
};

export default function App() {
  const [players, setPlayers] = useState<Player[]>([]);
  const [clubModelWeights, setClubModelWeights] = useState<ClubModelWeights>(DEFAULT_CLUB_MODEL_WEIGHTS);
  const [matches, setMatches] = useState<Match[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [videos, setVideos] = useState<Video[]>([]);

  const [activeTab, setActiveTab] = useState('dashboard');
  const tabHistory = useRef<string[]>([]);
  const unsavedMatchAnalysis = useRef(false);
  const handleAnalysisDirtyChange = useCallback((dirty: boolean) => { unsavedMatchAnalysis.current = dirty; }, []);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [selectedPlayerTab, setSelectedPlayerTab] = useState('resumen');
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [selectedClub, setSelectedClub] = useState<string | null>(null);
  const [playerClubFilter, setPlayerClubFilter] = useState<string | undefined>(undefined);
  const [playerStatusFilter, setPlayerStatusFilter] = useState<string | undefined>(undefined);
  const [playerCategoryFilter, setPlayerCategoryFilter] = useState<string | undefined>(undefined);
  const [playerOwnershipFilter, setPlayerOwnershipFilter] = useState<PlayerOwnership | undefined>(undefined);
  // Keeps the player list filters/sort/page while navigating to a player and back.
  const playerListStateRef = useRef<PlayerListViewState | undefined>(undefined);
  const handlePlayerListStateChange = useCallback((state: PlayerListViewState) => {
    playerListStateRef.current = state;
  }, []);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [editingReport, setEditingReport] = useState<Report | null>(null);
  const [isNewMatchOpen, setIsNewMatchOpen] = useState(false);
  const [editingMatch, setEditingMatch] = useState<Match | null>(null);
  const [isLinkPlayerOpen, setIsLinkPlayerOpen] = useState(false);
  const [reportToCreate, setReportToCreate] = useState<{playerId?: string, matchId?: string, mode?: 'RAPID' | 'COMPLETE'} | null>(null);

  // Auth state
  const [sessionUser, setSessionUser] = useState<{ id: string; email: string } | null>(null);
  const [userProfile, setUserProfile] = useState<Profile | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [allClients, setAllClients] = useState<Client[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const dataRequest = useRef(0);
  const [, setLoading] = useState(true);
  const [dbConnected, setDbConnected] = useState<boolean | null>(null);
  const [clubsCatalogNames, setClubsCatalogNames] = useState<string[]>([]);

  const userRole = (userProfile?.role ?? 'SCOUT') as UserRole;
  const userId = userProfile?.user_id ?? '';

  const confirmLeavingAnalysis = () => {
    if (!unsavedMatchAnalysis.current) return true;
    if (!window.confirm('Hay cambios sin guardar en Analista. ¿Salir y descartarlos?')) return false;
    unsavedMatchAnalysis.current = false;
    return true;
  };

  const navigateToTab = (tab: string) => {
    if (tab === activeTab) return;
    if (!confirmLeavingAnalysis()) return;
    tabHistory.current.push(activeTab);
    setActiveTab(tab);
  };

  const goBack = () => {
    if (!confirmLeavingAnalysis()) return;
    const previousTab = tabHistory.current.pop();
    if (!previousTab) return;
    if (activeTab === 'player_detail') setSelectedPlayer(null);
    if (activeTab === 'club_detail') setSelectedClub(null);
    if (activeTab === 'report_form') {
      setReportToCreate(null);
      setEditingReport(null);
    }
    setActiveTab(previousTab);
  };

  // Permiso de impresión: individual por usuario (gestionable en Usuarios y Roles),
  // no depende del rol. ADMIN/SUPERADMIN siempre pueden, para no bloquearse a sí mismos.
  const canPrint = userRole === 'ADMIN' || userRole === 'SUPERADMIN' || !!userProfile?.can_print;
  // Solo el SUPERADMIN concede este permiso, a usuarios concretos de cualquier rol.
  const canViewInsertionAuthor = userRole === 'SUPERADMIN' || !!userProfile?.can_view_insertion_author;

  // El SUPERADMIN puede "ver como" cualquier club desde el selector del sidebar.
  // El resto de roles siempre ven el club de su propio perfil.
  const [viewAsClubId, setViewAsClubId] = useState<string | null>(null);
  const effectiveClubId = userRole === 'SUPERADMIN'
    ? (viewAsClubId ?? userProfile?.club_id ?? null)
    : (userProfile?.club_id ?? null);

  useEffect(() => {
    let isMounted = true;

    // Timeout de seguridad de 4s para no dejar la pantalla bloqueada si el lock o la red tardan
    const authTimeout = setTimeout(() => {
      if (isMounted) {
        setAuthLoading(false);
        setLoading(false);
      }
    }, 4000);

    // 1. Obtener la sesión inicial
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (!isMounted) return;
        if (session?.user?.email) {
          setSessionUser({ id: session.user.id, email: session.user.email });
        } else {
          setAuthLoading(false);
          setLoading(false);
        }
      })
      .catch((error) => {
        console.error('No se pudo restaurar la sesión:', error);
        if (isMounted) {
          setAuthLoading(false);
          setLoading(false);
        }
      })
      .finally(() => {
        clearTimeout(authTimeout);
      });

    // 2. Suscribirse a cambios de estado de autenticación.
    // IMPORTANTE: El callback de onAuthStateChange NO debe ser asíncrono bloqueante
    // ni ejecutar llamadas a Supabase DB con await directamente dentro del listener,
    // ya que eso causa un deadlock con el lock interno de signInWithPassword.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      if (session?.user?.email) {
        setSessionUser({ id: session.user.id, email: session.user.email });
      } else {
        dataRequest.current += 1;
        setSessionUser(null);
        setUserProfile(null);
        setPlayers([]);
        setMatches([]);
        setReports([]);
        setVideos([]);
        setSelectedPlayer(null);
        setSelectedMatch(null);
        setEditingPlayer(null);
        setEditingReport(null);
        setReportToCreate(null);
        setIsQuickAddOpen(false);
        setIsNewMatchOpen(false);
        setEditingMatch(null);
        setIsLinkPlayerOpen(false);
        setClient(null);
        setViewAsClubId(null);
        setAuthLoading(false);
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(authTimeout);
      subscription.unsubscribe();
    };
  }, []);

  // Cargar perfil en efecto desacoplado para liberar el hilo de autenticación inmediatamente
  useEffect(() => {
    if (!sessionUser) return;
    let isCurrent = true;

    setUserProfile(null);
    setProfileError('');
    getProfile(sessionUser.id)
      .then((profile) => {
        if (!isCurrent) return;
        setUserProfile(profile);
        if (!profile) setProfileError('Tu cuenta no tiene un perfil asignado. Contacta con el administrador.');
      })
      .catch((error) => {
        console.error('Error al cargar perfil de usuario:', error);
        if (isCurrent) setProfileError('No se pudo comprobar tu acceso. Vuelve a iniciar sesión.');
      })
      .finally(() => {
        if (isCurrent) {
          setAuthLoading(false);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [sessionUser?.id, sessionUser?.email]);

  // Actualizar asignaciones al volver a la app tras un cambio administrativo.
  useEffect(() => {
    if (!sessionUser) return;
    let isCurrent = true;
    const refreshProfile = async () => {
      const { data, error } = await supabase.from('profiles').select('*')
        .eq('user_id', sessionUser.id).maybeSingle();
      if (!isCurrent) return;
      if (error) {
        console.error('No se pudo verificar el acceso al recuperar el foco:', error);
        setUserProfile(null);
        setProfileError('No se pudo verificar tu acceso. Vuelve a iniciar sesión.');
      } else {
        setUserProfile(data as Profile | null);
        setProfileError(data ? '' : 'Tu cuenta ya no tiene un perfil asignado.');
      }
    };
    window.addEventListener('focus', refreshProfile);
    return () => {
      isCurrent = false;
      window.removeEventListener('focus', refreshProfile);
    };
  }, [sessionUser?.id]);

  useEffect(() => {
    const request = ++dataRequest.current;
    setPlayers([]);
    setMatches([]);
    setReports([]);
    setVideos([]);
    setSelectedPlayer(null);
    setSelectedMatch(null);
    setEditingPlayer(null);
    setEditingReport(null);
    setReportToCreate(null);
    setIsQuickAddOpen(false);
    setIsNewMatchOpen(false);
    setEditingMatch(null);
    setIsLinkPlayerOpen(false);
    if (!userProfile?.active || !effectiveClubId) return;
    void bootstrapAndFetch(effectiveClubId, request);
    return () => { dataRequest.current += 1; };
  }, [userProfile?.user_id, userProfile?.active, userProfile?.role, userProfile?.category_ids?.join(','), effectiveClubId]);

  // Catálogo GLOBAL de clubes/equipos (tabla `clubs`, compartida por toda la
  // plataforma), para que los desplegables de selección de equipo (p.ej. al
  // crear un partido) muestren TODOS los clubes existentes y no solo los que
  // ya tienen jugadores seguidos por este club/entrenador.
  useEffect(() => {
    let cancelled = false;
    setClient(null);
    if (!effectiveClubId || !userProfile?.active) return;
    supabase
      .from('clients')
      .select('*')
      .eq('id', effectiveClubId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('No se pudo cargar el cliente:', error);
        else setClient(data as Client | null);
      });
    return () => { cancelled = true; };
  }, [effectiveClubId, userProfile?.user_id, userProfile?.active]);

  useEffect(() => {
    let cancelled = false;
    setClubsCatalogNames([]);
    if (!userProfile?.active) return;
    fetchVisibleClubNames(effectiveClubId)
      .then((names) => {
        if (!cancelled) setClubsCatalogNames(names.filter(Boolean));
      })
      .catch((error) => {
        console.error('Error al cargar catÃ¡logo visible de clubes:', error);
        if (!cancelled && (isNewMatchOpen || isQuickAddOpen)) {
          alert('No se pudo cargar el catálogo de clubes. Cierra el formulario y vuelve a abrirlo antes de seleccionar un equipo.');
        }
      });
    return () => { cancelled = true; };
  }, [userProfile?.user_id, userProfile?.active, effectiveClubId, isNewMatchOpen, isQuickAddOpen]);

  // Copia de seguridad automática (Plataforma → Copias de seguridad): solo el
  // SUPERADMIN, y solo si la activó en este navegador.
  useEffect(() => {
    if (userRole !== 'SUPERADMIN') return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    import('./lib/backupLocal').then(({ runAutoBackupIfDue }) => {
      if (cancelled) return;
      runAutoBackupIfDue(supabase);
      timer = setInterval(() => runAutoBackupIfDue(supabase), 15 * 60 * 1000);
    });
    return () => { cancelled = true; clearInterval(timer); };
  }, [userRole]);

  useEffect(() => {
    if (userRole !== 'SUPERADMIN') { setAllClients([]); return; }
    supabase
      .from('clients')
      .select('*')
      .order('name', { ascending: true })
      .then(({ data }) => setAllClients((data as Client[]) || []));
  }, [userRole]);

  const handleLogout = async () => {
    if (!confirmLeavingAnalysis()) return;
    dataRequest.current += 1;
    await signOut();
    setSessionUser(null);
    setUserProfile(null);
    setPlayers([]);
    setMatches([]);
    setReports([]);
    setVideos([]);
    setViewAsClubId(null);
    tabHistory.current = [];
    setActiveTab('dashboard');
  };

  const allClubNames = useMemo(() => catalogClubNames(clubsCatalogNames), [clubsCatalogNames]);

  // Jugadores filtrados según rol
  const scopedPlayers = useMemo(() => {
    if (userRole === 'ENTREN') {
      const categories = getTrainerCategories(userProfile);
      return players.filter(p => categories.includes(calculateCategory(p.birth_year, p.birth_date)));
    }
    if (userRole === 'SCOUT_F11' || userRole === 'COORD_F11') {
      return players.filter(p => isF11Category(calculateCategory(p.birth_year, p.birth_date)));
    }
    if (userRole === 'SCOUT_F8' || userRole === 'COORD_F8') {
      return players.filter(p => isF8Category(calculateCategory(p.birth_year, p.birth_date)));
    }
    return players;
  }, [players, userRole, userProfile?.category_id, userProfile?.category_ids]);

  // Informes filtrados según rol
  const scopedReports = useMemo(() => {
    if (userRole === 'ENTREN') {
      const categories = getTrainerCategories(userProfile);
      return reports.filter(r => {
        const p = players.find(pl => pl.id === r.player_id);
        return p && categories.includes(calculateCategory(p.birth_year, p.birth_date));
      });
    }
    if (userRole === 'SCOUT_F11' || userRole === 'COORD_F11') {
      return reports.filter(r => {
        const p = players.find(pl => pl.id === r.player_id);
        return p && isF11Category(calculateCategory(p.birth_year, p.birth_date));
      });
    }
    if (userRole === 'SCOUT_F8' || userRole === 'COORD_F8') {
      return reports.filter(r => {
        const p = players.find(pl => pl.id === r.player_id);
        return p && isF8Category(calculateCategory(p.birth_year, p.birth_date));
      });
    }
    return reports;
  }, [reports, players, userRole, userProfile?.category_id, userProfile?.category_ids]);

  const scopedVideos = useMemo(() => {
    if (userRole !== 'ENTREN') return videos;
    const playerIds = new Set(scopedPlayers.map(player => player.id));
    return videos.filter(video => playerIds.has(video.player_id));
  }, [videos, userRole, scopedPlayers]);

  const findReusableReport = (incoming: { player_id: string; match_id?: string; report_date?: string }) => {
    const samePlayerReports = reports
      .filter(report => report.player_id === incoming.player_id)
      .sort((a, b) => getReportTimestamp(b) - getReportTimestamp(a));

    if (incoming.match_id) {
      const exactMatch = samePlayerReports.find(report => report.match_id === incoming.match_id);
      if (exactMatch) return exactMatch;
    }

    const incomingDay = getReportDay(incoming.report_date || new Date().toISOString());
    const sameDayReports = samePlayerReports.filter(report => getReportDay(report.report_date || report.created_at) === incomingDay);

    if (sameDayReports.length === 1) {
      return sameDayReports[0];
    }

    return sameDayReports.find(report => isMinimalReport(report) || !report.match_id || !incoming.match_id) || null;
  };

  const bootstrapAndFetch = async (forClubId: string, request: number) => {
    setLoading(true);
    try {
      // Check if Supabase is configured
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const isConfigured = supabaseUrl && supabaseUrl !== 'https://placeholder.supabase.co';

      if (!isConfigured) {
        alert('ADVERTENCIA: Supabase no está configurado. Ve a Ajustes (icono engranaje) y añade VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para activar la base de datos.');
        setLoading(false);
        return;
      }

      // Player/match queries no dependen de nada más, así que se lanzan ya
      // junto con el resto de peticiones independientes (en paralelo en vez
      // de en cadena) para minimizar los saltos de red al arrancar.
      let playersQuery = supabase.from('players').select('*').order('created_at', { ascending: false });
      if (forClubId) playersQuery = playersQuery.eq('owner_club_id', forClubId);

      let matchesQuery = supabase.from('matches').select('*');
      if (forClubId) matchesQuery = matchesQuery.eq('owner_club_id', forClubId);

      const [
        { error: healthError },
        { data: playersData, error: playersError },
        { data: matchesData, error: matchesError },
      ] = await Promise.all([
        // Check if players table exists and is accessible
        supabase.from('players').select('id').limit(1),
        playersQuery,
        matchesQuery,
      ]);
      if (request !== dataRequest.current) return;

      if (healthError) {
        console.error('Table access error:', healthError);
        setDbConnected(false);
        alert('ADVERTENCIA: No se puede acceder a la tabla "players" en Supabase. Asegúrate de haber ejecutado el script SQL en el editor de Supabase.');
      } else {
        setDbConnected(true);
      }

      let resolvedClubModelWeights = DEFAULT_CLUB_MODEL_WEIGHTS;
      {
        const { data: ratingWeightsRow, error: weightsError } = await supabase
          .from('rating_weights')
          .select('*')
          .eq('club_id', forClubId)
          .maybeSingle();
        if (weightsError) throw weightsError;
        if (request !== dataRequest.current) return;
        resolvedClubModelWeights = mapRatingWeightsToClubModel(ratingWeightsRow);
        setClubModelWeights(resolvedClubModelWeights);
      }

      if (playersError) {
        console.error('Fetch players error:', playersError);
        throw playersError;
      }
      if (matchesError) throw matchesError;

      if (playersData) {
        // Recalcular siempre la edad en cliente para no depender del valor guardado en BD
        setPlayers((playersData as Player[]).map(p => ({
          ...applyClubModelToPlayer(p, resolvedClubModelWeights),
          calculated_age: computeAge(p.birth_date, p.birth_year),
        })));
      } else {
        setPlayers([]);
      }

      setMatches(matchesData && matchesData.length > 0 ? (matchesData as Match[]) : []);

      const playerIds = (playersData || []).map((p: Player) => p.id);
      const idsForQuery = playerIds.length > 0 ? playerIds : ['00000000-0000-0000-0000-000000000000'];

      let reportsQuery = supabase.from('reports').select('*');
      if (forClubId) reportsQuery = reportsQuery.in('player_id', idsForQuery);

      let videosQuery = supabase.from('videos').select('*').order('created_at', { ascending: false });
      if (forClubId) videosQuery = videosQuery.in('player_id', idsForQuery);

      const [{ data: reportsData, error: reportsError }, { data: videosData, error: videosError }] = await Promise.all([reportsQuery, videosQuery]);
      if (request !== dataRequest.current) return;
      if (reportsError) throw reportsError;
      if (videosError) throw videosError;
      setReports(reportsData && reportsData.length > 0 ? (reportsData as Report[]) : []);
      setVideos(videosData && videosData.length > 0 ? (videosData as Video[]) : []);

    } catch (err) {
      console.error('Bootstrap error:', err);
      if (request === dataRequest.current) alert('No se pudieron cargar los datos del cliente. Comprueba tu sesión y los permisos de Supabase.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPlayer = (player: Player, tab: string = 'resumen') => {
    const freshPlayer = players.find(p => p.id === player.id) || player;
    void recordFirstPlayerOpen({
      clientId: freshPlayer.owner_club_id || effectiveClubId,
      actorId: userId,
      actorName: userProfile?.full_name || userProfile?.email || sessionUser?.email || 'Usuario',
      playerId: freshPlayer.id,
    });
    setSelectedPlayer(freshPlayer);
    setSelectedPlayerTab(tab);
    navigateToTab('player_detail');
  };

  const handleSelectMatch = (match: Match) => {
    setSelectedMatch(match);
    navigateToTab('match_detail');
  };

  const applyCurrentClubModel = (player: Player) => applyClubModelToPlayer(player, clubModelWeights);
  const ownClubNames = useMemo(() => getOwnClubNames(client), [client?.name]);

  const navigateToPlayersFromDashboard = (statusFilter?: string, ownership?: PlayerOwnership) => {
    setPlayerStatusFilter(statusFilter);
    setPlayerOwnershipFilter(ownership);
    setPlayerClubFilter(undefined);
    setPlayerCategoryFilter(undefined);
    playerListStateRef.current = undefined;
    navigateToTab('players');
  };

  const handlePlayersImported = (clientId: string, imported: Player[]) => {
    if (clientId !== effectiveClubId) return;
    setPlayers(prev => [...imported.map(applyCurrentClubModel), ...prev]);
  };

  const handleClubModelWeightsSaved = (nextWeights: ClubModelWeights) => {
    setClubModelWeights(nextWeights);
    setPlayers(prev => prev.map(player => applyClubModelToPlayer(player, nextWeights)));
    setSelectedPlayer(prev => prev ? applyClubModelToPlayer(prev, nextWeights) : prev);
  };

  // Helper to clean player data for Supabase
  const preparePlayerForDB = async (player: Player) => {
    // Define exact fields allowed in the DB to avoid "column does not exist" errors
    const allowedFields = [
      'id', 'club_id', 'first_name', 'last_name', 'full_name', 'birth_year', 'calculated_age',
      'birth_date', 'nationality', 'category_id', 'current_team_id', 'club_name', 'league',
      'usual_number', 'main_position', 'secondary_positions', 'dominant_foot',
      'approximate_height', 'approximate_weight', 'area', 'source', 'avatar_url',
      'status', 'interest_level', 'global_rating', 'potential_rating', 'strengths',
      'weaknesses', 'why_interested', 'main_strength', 'main_doubt', 'differential_talent',
      'club_fit', 'risk_level', 'next_step', 'has_video', 'has_images', 'short_name',
      'competition', 'lateralidad', 'tracking_history', 'rating_technical', 'rating_tactical',
      'rating_physical', 'rating_mental', 'rating_velo_despl', 'rating_acel', 'rating_fuerza',
      'rating_resis', 'rating_agil', 'rating_coord', 'rating_velo_reac', 'rating_poten',
      'rating_recup_fatiga', 'rating_tenden_lesion', 'rating_pase_corto', 'rating_pase_largo',
      'rating_ctrl_balon', 'rating_tiro', 'rating_regate', 'rating_conduc', 'rating_superf_cont',
      'rating_despeje', 'rating_entrada', 'rating_pierna_menos', 'rating_posic', 'rating_cobertura',
      'rating_repliegue', 'rating_ayuda_def', 'rating_marcajes', 'rating_dom_espacios',
      'rating_vigilancias', 'rating_apoyos_off', 'rating_desmarques', 'rating_temporiz',
      'rating_liderazgo', 'rating_caracter', 'rating_competitiv', 'rating_companerismo',
      'rating_mentalidad', 'rating_agresividad', 'rating_polivalencia', 'rating_inteligencia',
      'rating_comunicacion', 'rating_personalidad', 'rating_juego_aereo', 'custom_ratings',
      'rating_competitive', 'rating_decision_making', 'rating_pace', 'rating_intelligence',
      'rating_personality', 'rating_potential', 'rating_club_fit', 'risks_analysis',
      'improvement_margin', 'player_type', 'ideal_role',
      'current_level_club', 'future_level_estimated', 'comparison_players', 'technical_profile',
      'tactical_profile', 'physical_profile', 'mental_profile', 'birth_place', 'passport',
      'agent_name', 'weight_kg', 'info_source', 'general_observations', 'verification_status',
      'contact_own', 'contact_tutor1', 'contact_tutor1_role', 'contact_other', 'contact_other_role',
      'created_by', 'owner_club_id', 'decision_final', 'decision_date', 'possible_duplicate'
    ];

    const cleaned: any = {};
    allowedFields.forEach(field => {
      if ((player as any)[field] !== undefined) {
        cleaned[field] = (player as any)[field];
      } else if (field === 'risk_level') {
        // risk_level puede limpiarse a "N/A" explícitamente (valor undefined
        // intencional). A diferencia del resto de campos, aquí sí hay que
        // enviar null para que el UPDATE lo borre en la BD en vez de omitirlo
        // (omitir el campo dejaría el valor anterior sin cambios).
        cleaned[field] = null;
      }
    });

    // Siempre recalcular la edad a partir de los datos actuales, nunca confiar en el valor guardado
    cleaned.calculated_age = computeAge(player.birth_date, player.birth_year) ?? null;

    if (!isValidUUID(cleaned.id)) delete cleaned.id;
    
    // Resolver siempre el equipo elegido: un UUID anterior puede seguir siendo
    // valido aunque el scout haya cambiado el nombre del club.
    const resolveClubByName = async () => {
      cleaned.club_id = null;
      const clubName = (cleaned.club_name || '').trim();
      if (!clubName) return;
      const club = await findOrCreateClub(clubName);
      if (!club) throw new Error('No se pudo relacionar el jugador con el club seleccionado.');
      cleaned.club_id = club.id;
      cleaned.club_name = club.name;
    };

    if (cleaned.club_name !== undefined || !isValidUUID(cleaned.club_id)) {
      await resolveClubByName();
    } else {
      // UUID válido en formato pero puede no existir en la tabla
      const { data: clubExists } = await supabase
        .from('clubs').select('id').eq('id', cleaned.club_id).limit(1);
      if (!clubExists || !clubExists[0]) {
        await resolveClubByName();
      }
    }
    
    if (cleaned.current_team_id && !isValidUUID(cleaned.current_team_id)) {
      const { data: teams, error } = await supabase.from('teams').select('id').eq('owner_club_id', effectiveClubId).limit(1);
      if (error) throw error;
      if (teams && teams[0]) cleaned.current_team_id = teams[0].id;
      else delete cleaned.current_team_id;
    }

    // created_by es UUID: cadena vacía o valor no-UUID debe ir como null
    if (cleaned.created_by !== undefined && !isValidUUID(cleaned.created_by)) {
      cleaned.created_by = null;
    }

    return cleaned;
  };

  const buildPlayerHistoryFromTimestamps = (player: Player): HistoryLog[] => {
    const entries: HistoryLog[] = [];
    if (player.created_at) {
      entries.push({
        id: `${player.id}-created`,
        player_id: player.id,
        user_id: isValidUUID(player.created_by || '') ? player.created_by : null,
        field: 'registro creado',
        old_value: null,
        new_value: null,
        created_at: player.created_at,
      });
    }

    if (player.updated_at && player.updated_at !== player.created_at) {
      entries.unshift({
        id: `${player.id}-updated`,
        player_id: player.id,
        user_id: isValidUUID(player.created_by || '') ? player.created_by : null,
        field: 'última edición',
        old_value: null,
        new_value: null,
        created_at: player.updated_at,
      });
    }

    return entries;
  };

  // Helper to clean report data for Supabase
  const prepareReportForDB = async (report: Report) => {
    const allowedFields = [
      'id', 'player_id', 'match_id', 'observer_id', 'report_date', 'category_id',
      'position_played', 'minutes_observed', 'match_context', 'technical_comment', 
      'tactical_comment', 'physical_comment', 'mental_comment', 'strengths', 
      'weaknesses', 'key_actions', 'doubts', 'recommendation', 'next_step', 
      'match_rating', 'rating_physical', 'rating_technical', 'rating_tactical', 
      'rating_mental', 'custom_ratings', 'video_urls', 'observer_role'
    ];

    const cleaned: any = {};
    allowedFields.forEach(field => {
      if ((report as any)[field] !== undefined) {
        cleaned[field] = (report as any)[field];
      }
    });

    if (!isValidUUID(cleaned.id)) delete cleaned.id;

    // Convertir cadenas vacías en campos UUID a null
    const uuidFields = ['player_id', 'match_id', 'observer_id'];
    uuidFields.forEach(field => {
      if (cleaned[field] === '' || cleaned[field] === null) {
        cleaned[field] = null;
      }
    });

    // player_id MUST be a valid UUID
    if (cleaned.player_id && !isValidUUID(cleaned.player_id)) {
      const realPlayer = players.find(p => p.id === cleaned.player_id);
      if (realPlayer && isValidUUID(realPlayer.id)) {
        cleaned.player_id = realPlayer.id;
      } else {
        delete cleaned.player_id;
      }
    }

    // match_id: si no es UUID válido, poner null
    if (cleaned.match_id !== null && cleaned.match_id !== undefined && !isValidUUID(cleaned.match_id)) {
      cleaned.match_id = null;
    }

    // observer_id: si no es UUID válido, poner null
    if (cleaned.observer_id !== null && cleaned.observer_id !== undefined && !isValidUUID(cleaned.observer_id)) {
      cleaned.observer_id = null;
    }

    return cleaned;
  };

  const handleSavePlayer = async (newPlayerData: any) => {
    if (userRole === 'ENTREN') {
      const birthYear = Number(newPlayerData.birth_year) || (editingPlayer ? undefined : 2005);
      const category = calculateCategory(birthYear, newPlayerData.birth_date);
      if (!getTrainerCategories(userProfile).includes(category)) {
        alert('Solo puedes guardar jugadores de las categorías que te ha asignado el administrador.');
        return;
      }
    }
    if (editingPlayer) {
      const updatedPlayer = applyCurrentClubModel({
        ...editingPlayer, 
        full_name: newPlayerData.name,
        first_name: newPlayerData.name?.split(' ')[0] || '',
        last_name: newPlayerData.name?.split(' ').slice(1).join(' ') || '',
        short_name: newPlayerData.name ? newPlayerData.name.toUpperCase() : editingPlayer.short_name,
        main_position: newPlayerData.position,
        birth_date: newPlayerData.birth_date || undefined,
        birth_year: Number(newPlayerData.birth_year),
        calculated_age: computeAge(newPlayerData.birth_date, Number(newPlayerData.birth_year)),
        dominant_foot: newPlayerData.dominant_foot,
        status: newPlayerData.status,
        interest_level: Number(newPlayerData.rating),
        global_rating: Number(newPlayerData.rating),
        potential_rating: Number(newPlayerData.potential_rating),
        club_name: newPlayerData.team || editingPlayer.club_name,
        category_id: newPlayerData.category || editingPlayer.category_id,
        strengths: typeof newPlayerData.strengths === 'string' 
          ? newPlayerData.strengths.split(',').map((s: string) => s.trim()).filter(Boolean)
          : newPlayerData.strengths || editingPlayer.strengths,
        weaknesses: typeof newPlayerData.weaknesses === 'string'
          ? newPlayerData.weaknesses.split(',').map((w: string) => w.trim()).filter(Boolean)
          : newPlayerData.weaknesses || editingPlayer.weaknesses,
        why_interested: newPlayerData.why_interested || editingPlayer.why_interested,
        main_strength: newPlayerData.main_strength || editingPlayer.main_strength,
        main_doubt: newPlayerData.main_doubt || editingPlayer.main_doubt,
        differential_talent: newPlayerData.differential_talent || editingPlayer.differential_talent,
        risk_level: newPlayerData.risk_level || editingPlayer.risk_level,
        next_step: newPlayerData.next_step || editingPlayer.next_step,
        updated_at: new Date().toISOString()
      });

      try {
        const cleaned = await preparePlayerForDB(updatedPlayer);
        const { data, error } = await supabase.from('players').update(cleaned).eq('id', updatedPlayer.id).select().single();
        if (error) throw error;
        const savedPlayer = applyCurrentClubModel(data as Player);
        setPlayers(prev => prev.map(p => p.id === savedPlayer.id ? savedPlayer : p));
        if (selectedPlayer?.id === savedPlayer.id) setSelectedPlayer(savedPlayer);
        setEditingPlayer(null);
        void recordActivity({ clientId: savedPlayer.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'player_updated', entityType: 'jugador', entityId: savedPlayer.id, entityLabel: savedPlayer.full_name });
      } catch (err) {
        console.error('Supabase update failed:', err);
        alert('No se pudo guardar el jugador: ' + (err instanceof Error ? err.message : String(err)));
        return;
      }

    } else {
      const birthYear = Number(newPlayerData.birth_year) || 2005;
      const newPlayer: Player = applyCurrentClubModel({
        id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : '00000000-0000-0000-0000-000000000000', // Placeholder or omitted
        club_id: undefined, // Will be fixed in preparePlayerForDB
        first_name: newPlayerData.name?.split(' ')[0] || '',
        last_name: newPlayerData.name?.split(' ').slice(1).join(' ') || '',
        full_name: newPlayerData.name || 'Sin Nombre',
        birth_date: newPlayerData.birth_date || undefined,
        birth_year: birthYear,
        calculated_age: computeAge(newPlayerData.birth_date, birthYear),
        category_id: undefined,
        current_team_id: undefined,
        club_name: newPlayerData.team || 'Equipo Demo',
        main_position: newPlayerData.position || '',
        dominant_foot: newPlayerData.dominant_foot || 'RIGHT',
        status: newPlayerData.status || 'TRACKING',
        interest_level: Number(newPlayerData.rating) || 3,
        global_rating: Number(newPlayerData.rating) || 3,
        potential_rating: Number(newPlayerData.potential_rating) || (Number(newPlayerData.rating || 3) + 1),
        short_name: newPlayerData.name?.toUpperCase() || 'SIN NOMBRE',
        lateralidad: newPlayerData.dominant_foot === 'RIGHT' ? 'DIESTRO' : newPlayerData.dominant_foot === 'LEFT' ? 'ZURDO' : 'AMBIDIESTRO',
        competition: 'GENERAL',
        strengths: typeof newPlayerData.strengths === 'string'
          ? newPlayerData.strengths.split(',').map((s: string) => s.trim()).filter(Boolean)
          : (newPlayerData.reason ? [newPlayerData.reason] : []),
        weaknesses: typeof newPlayerData.weaknesses === 'string'
          ? newPlayerData.weaknesses.split(',').map((w: string) => w.trim()).filter(Boolean)
          : [],
        why_interested: newPlayerData.why_interested || '',
        main_strength: newPlayerData.main_strength || '',
        main_doubt: newPlayerData.main_doubt || '',
        differential_talent: newPlayerData.differential_talent || '',
        risk_level: newPlayerData.risk_level || 'LOW',
        next_step: newPlayerData.next_step || '',
        has_video: !!newPlayerData.videoUrl,
        has_images: false,
        possible_duplicate: false,
        created_by: '',
        owner_club_id: effectiveClubId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      if (newPlayer.id === '00000000-0000-0000-0000-000000000000') {
        const fallbackId = `temp-${Date.now()}`;
        (newPlayer as any).id = fallbackId;
      }
      
      // Supabase Insert
      try {
        const cleaned = await preparePlayerForDB(newPlayer);
        // If we have a temp ID, omit it so Supabase generates a real UUID
        if (newPlayer.id.startsWith('temp-')) {
          delete cleaned.id;
        }

        const { data, error } = await supabase.from('players').insert([cleaned]).select().single();
        
        if (error) throw error;
        newPlayer.id = data.id;
        setPlayers(prev => [applyCurrentClubModel(data as Player), ...prev]);
        void recordActivity({ clientId: data.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'player_created', entityType: 'jugador', entityId: data.id, entityLabel: data.full_name });
      } catch (err) {
        console.error('Supabase insert failed:', err);
        alert('No se pudo guardar el jugador: ' + (err instanceof Error ? err.message : String(err)));
        return;
      }

      if (newPlayerData.matchId) {
        setMatches(prevMatches => prevMatches.map(m => 
          m.id === newPlayerData.matchId 
            ? { ...m, observed_players_ids: [...m.observed_players_ids, newPlayer.id] } 
            : m
        ));
      }

      if (newPlayerData.videoUrl) {
        const newVideo: Video = {
          id: `v-${Date.now()}`,
          player_id: newPlayer.id,
          match_id: newPlayerData.matchId,
          url: newPlayerData.videoUrl,
          platform: 'URL',
          title: 'Vídeo Inicial',
          is_key: true,
          pending_review: true,
          created_at: new Date().toISOString(),
        };
        setVideos([newVideo, ...videos]);
      }
    }
    setIsQuickAddOpen(false);
  };

  const handleDeletePlayer = async (playerId: string) => {
    setPlayers(players.filter(p => p.id !== playerId));
    setSelectedPlayer(null);
    navigateToTab('players');

    // Supabase
    await supabase.from('players').delete().eq('id', playerId);
  };

  const handleEditPlayer = (player: Player) => {
    setEditingPlayer(player);
    setIsQuickAddOpen(true);
  };

  const handlePlayerPatched = (playerId: string, patch: Partial<Player>) => {
    setPlayers(prev => prev.map(p => p.id === playerId ? { ...p, ...patch } : p));
    setSelectedPlayer(prev => prev?.id === playerId ? { ...prev, ...patch } : prev);
  };

  // Actualización semanal desde La Preferente: al abrir la app, los jugadores
  // vinculados que no se hayan actualizado desde el último lunes.
  const laPreferenteAutoSyncFor = useRef<string | null>(null);
  useEffect(() => {
    if (!effectiveClubId || laPreferenteAutoSyncFor.current === effectiveClubId) return;
    if (!players.some(p => p.lapreferente_url && isLaPreferenteSyncDue(p.lapreferente_synced_at))) return;
    laPreferenteAutoSyncFor.current = effectiveClubId;
    void syncDueLaPreferentePlayers(players, result =>
      handlePlayerPatched(result.playerId, { lapreferente_synced_at: result.syncedAt }),
    ).then(({ failed }) => {
      if (failed.length > 0) console.warn('La Preferente: no se pudieron actualizar algunos jugadores', failed);
    });
  }, [players, effectiveClubId]);

  // Igual con las estadísticas oficiales de Futgal (temporada en curso).
  const futgalAutoSyncFor = useRef<string | null>(null);
  useEffect(() => {
    if (!effectiveClubId || futgalAutoSyncFor.current === effectiveClubId) return;
    if (!players.some(p => p.futgal_url && isFutgalSyncDue(p.futgal_synced_at))) return;
    futgalAutoSyncFor.current = effectiveClubId;
    void syncDueFutgalPlayers(players, result =>
      handlePlayerPatched(result.playerId, { futgal_synced_at: result.syncedAt, futgal_stats: result.stats }),
    ).then(({ failed }) => {
      if (failed.length > 0) console.warn('Futgal: no se pudieron actualizar algunos jugadores', failed);
    });
  }, [players, effectiveClubId]);

  // Botón «Actualizar todos»: La Preferente + Futgal de todos los jugadores vinculados, aunque ya se hayan actualizado esta semana.
  const [externalSync, setExternalSync] = useState<{ running: boolean; done: number; total: number; message: string }>({ running: false, done: 0, total: 0, message: '' });
  const linkedPlayersCount = useMemo(() => players.filter(p => p.lapreferente_url || p.futgal_url).length, [players]);
  const handleSyncAllExternal = async () => {
    if (externalSync.running) return;
    laPreferenteAutoSyncFor.current = effectiveClubId;
    futgalAutoSyncFor.current = effectiveClubId;
    const total = players.filter(p => p.lapreferente_url).length + players.filter(p => p.futgal_url).length;
    let done = 0;
    const tick = () => setExternalSync(prev => ({ ...prev, done: ++done }));
    setExternalSync({ running: true, done: 0, total, message: '' });
    const lp = await syncDueLaPreferentePlayers(players, result => {
      handlePlayerPatched(result.playerId, { lapreferente_synced_at: result.syncedAt });
      tick();
    }, { force: true });
    const fg = await syncDueFutgalPlayers(players, result => {
      handlePlayerPatched(result.playerId, { futgal_synced_at: result.syncedAt, futgal_stats: result.stats });
      tick();
    }, { force: true });
    const failed = [...lp.failed, ...fg.failed];
    if (failed.length > 0) console.warn('Actualización de La Preferente / Futgal con errores', { laPreferente: lp.failed, futgal: fg.failed });
    setExternalSync({
      running: false,
      done,
      total,
      message: `Actualizados: ${lp.synced.length} de La Preferente y ${fg.synced.length} de Futgal${failed.length > 0 ? ` · ${failed.length} con error (revisa su enlace)` : ''}.`,
    });
  };

  const handleUpdatePlayer = async (updatedPlayer: Player) => {
    if (userRole === 'ENTREN' && !getTrainerCategories(userProfile).includes(calculateCategory(updatedPlayer.birth_year, updatedPlayer.birth_date))) {
      alert('Solo puedes guardar jugadores de las categorías que te ha asignado el administrador.');
      return;
    }
    const normalizedPlayer = applyCurrentClubModel(updatedPlayer);

    // Local update for immediate feedback
    setPlayers(prev => prev.map(p => p.id === normalizedPlayer.id ? normalizedPlayer : p));
    if (selectedPlayer?.id === normalizedPlayer.id) {
      setSelectedPlayer(normalizedPlayer);
    }

    // Persist to Supabase
    try {
      if (isValidUUID(normalizedPlayer.id)) {
        const cleaned = await preparePlayerForDB(normalizedPlayer);

        const { error } = await supabase
          .from('players')
          .update(cleaned)
          .eq('id', normalizedPlayer.id);

        if (error) {
          console.error('Error updating player in Supabase:', error);
          alert('Error al actualizar en la base de datos: ' + error.message);
        } else {
          void recordActivity({ clientId: normalizedPlayer.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'player_updated', entityType: 'jugador', entityId: normalizedPlayer.id, entityLabel: normalizedPlayer.full_name });
        }
      } else {
        console.warn('Cannot update player with non-UUID id in Supabase');
        alert('ADVERTENCIA: El ID del jugador no es válido para Supabase. Intenta añadirlo de nuevo.');
      }
    } catch (err) {
      console.error('Supabase update exception:', err);
      alert('No se pudo guardar el jugador: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleCreateReport = (playerId?: string, matchId?: string, mode: 'RAPID' | 'COMPLETE' = 'RAPID') => {
    setEditingReport(null);
    setReportToCreate({ playerId, matchId, mode });
    navigateToTab('report_form');
  };

  const handleEditReport = (report: Report) => {
    setEditingReport(report);
    setReportToCreate({ 
      playerId: report.player_id, 
      matchId: report.match_id, 
      mode: report.technical_comment || report.tactical_comment ? 'COMPLETE' : 'RAPID' 
    });
    navigateToTab('report_form');
  };

  const handleDeleteReport = async (reportId: string) => {
    setReports(prev => prev.filter(r => r.id !== reportId));
    // Supabase
    await supabase.from('reports').delete().eq('id', reportId);
  };

  const handleLinkPlayerToMatch = async (playerIds: string[]) => {
    if (!selectedMatch || playerIds.length === 0) return;
    const existing = selectedMatch.observed_players_ids || [];
    const toAdd = playerIds.filter(id => !existing.includes(id));
    if (toAdd.length === 0) return;
    const updatedIds = [...existing, ...toAdd];
    setMatches(prev => prev.map(m =>
      m.id === selectedMatch.id ? { ...m, observed_players_ids: updatedIds } : m
    ));
    setSelectedMatch(prev => prev ? { ...prev, observed_players_ids: updatedIds } : prev);
    setIsLinkPlayerOpen(false);
    await supabase.from('matches').update({ observed_players_ids: updatedIds }).eq('id', selectedMatch.id);
  };

  const handleUnlinkPlayerFromMatch = async (playerId: string) => {
    if (!selectedMatch) return;
    const updatedIds = (selectedMatch.observed_players_ids || []).filter(id => id !== playerId);
    setMatches(prev => prev.map(m =>
      m.id === selectedMatch.id ? { ...m, observed_players_ids: updatedIds } : m
    ));
    setSelectedMatch(prev => prev ? { ...prev, observed_players_ids: updatedIds } : prev);
    await supabase.from('matches').update({ observed_players_ids: updatedIds }).eq('id', selectedMatch.id);
  };

  const handleSaveMatchAnalysis = async (matchId: string, analysis: MatchAnalysis) => {
    const updated = await saveMatchAnalysis(supabase, matchId, analysis);
    setMatches(previous => previous.map(match => match.id === matchId ? updated : match));
    setSelectedMatch(previous => previous?.id === matchId ? updated : previous);
  };

  const handleSaveMatch = async (matchData: MatchFormData) => {
    if (editingMatch) {
      const { data, error } = await supabase.from('matches')
        .update(matchData).eq('id', editingMatch.id).select().single();
      if (error) throw new Error('No se pudo actualizar el partido: ' + error.message);
      const updated = data as Match;
      setMatches(prev => prev.map(match => match.id === updated.id ? updated : match));
      setSelectedMatch(prev => prev?.id === updated.id ? updated : prev);
      return;
    }
    const newMatch: Match = {
      id: crypto.randomUUID(),
      owner_club_id: effectiveClubId,
      date: matchData.date || new Date().toISOString(),
      home_team: matchData.home_team,
      away_team: matchData.away_team,
      competition: matchData.competition,
      venue: matchData.venue,
      score: matchData.score,
      observed_players_ids: [],
      created_at: new Date().toISOString(),
    };

    const { data: inserted, error } = await supabase.from('matches').insert([newMatch]).select().single();
    if (error) throw new Error('No se pudo guardar el partido: ' + error.message);
    setMatches(prev => [inserted as Match, ...prev]);
    void recordActivity({ clientId: effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'match_created', entityType: 'partido', entityId: inserted.id, entityLabel: `${newMatch.home_team} - ${newMatch.away_team}` });
  };

  const handleDeleteMatch = async (match: Match) => {
    const { error: reportsError } = await supabase.from('reports')
      .update({ match_id: null }).eq('match_id', match.id);
    if (reportsError) throw new Error('No se pudo borrar el partido: ' + reportsError.message);
    setReports(prev => prev.map(report => report.match_id === match.id ? { ...report, match_id: undefined } : report));

    const { error: videosError } = await supabase.from('videos')
      .update({ match_id: null }).eq('match_id', match.id);
    if (videosError) throw new Error('El partido no se ha borrado. Los informes se han conservado y desvinculado, pero no se pudieron desvincular los vídeos: ' + videosError.message);
    setVideos(prev => prev.map(video => video.match_id === match.id ? { ...video, match_id: undefined } : video));

    const { error } = await supabase.from('matches').delete().eq('id', match.id).select('id').single();
    if (error) throw new Error('El partido no se ha borrado. Los informes y vídeos se han conservado y desvinculado. Puedes reintentar el borrado: ' + error.message);
    setMatches(prev => prev.filter(item => item.id !== match.id));
    setSelectedMatch(null);
    tabHistory.current = tabHistory.current.filter(tab => tab !== 'match_detail');
    setActiveTab('matches');
  };

  const handleMergeReports = async (reportIds: string[]) => {
    const reportsToMerge = reports.filter(r => reportIds.includes(r.id));
    if (reportsToMerge.length < 2) return;

    const firstReport = reportsToMerge[0];
    const player = players.find(p => p.id === firstReport.player_id);
    if (!player) return;

    // Simplified merge: take average rating and concatenated comments
    const mergedReport: Report = {
      ...firstReport,
      id: `r-merged-${Date.now()}`,
      report_date: new Date().toISOString(),
      match_rating: Math.round(reportsToMerge.reduce((acc, r) => acc + r.match_rating, 0) / reportsToMerge.length),
      technical_comment: reportsToMerge.map(r => r.technical_comment).filter(Boolean).join('\n---\n'),
      tactical_comment: reportsToMerge.map(r => r.tactical_comment).filter(Boolean).join('\n---\n'),
      physical_comment: reportsToMerge.map(r => r.physical_comment).filter(Boolean).join('\n---\n'),
      mental_comment: reportsToMerge.map(r => r.mental_comment).filter(Boolean).join('\n---\n'),
      strengths: Array.from(new Set(reportsToMerge.flatMap(r => r.strengths))),
      weaknesses: Array.from(new Set(reportsToMerge.flatMap(r => r.weaknesses))),
      created_at: new Date().toISOString(),
    };

    setReports([mergedReport, ...reports.filter(r => !reportIds.includes(r.id))]);
    
    // Supabase (transaction-like)
    for (const id of reportIds) {
      await supabase.from('reports').delete().eq('id', id);
    }
    await supabase.from('reports').insert([mergedReport]);
  };

  const handleSaveReport = async (data: any) => {
    // Auto-detect existing report for same player+match to prevent duplicates.
    // This covers the workflow: quick field report → complete at home → add data later
    // all on the same player+match = one single report (always UPDATE after first save).
    let effectiveEditingReport = editingReport;
    if (!effectiveEditingReport && data.player_id) {
      if (data.match_id) {
        // Same player + same match → always one report
        effectiveEditingReport = reports.find(r =>
          r.player_id === data.player_id && r.match_id === data.match_id
        ) || null;
      } else {
        // No match linked → same player + same date → one report per day
        const day = (data.report_date || '').split('T')[0];
        effectiveEditingReport = reports.find(r => {
          const rDay = (r.report_date || r.created_at || '').split('T')[0];
          return r.player_id === data.player_id && !r.match_id && rDay === day;
        }) || null;
      }
    }

    if (!effectiveEditingReport && data.player_id) {
      effectiveEditingReport = findReusableReport({
        player_id: data.player_id,
        match_id: data.match_id,
        report_date: data.report_date,
      });
    }

    // 1. Create or Update Report object
    const reportData: Report = {
      ...(effectiveEditingReport || {}),
      id: effectiveEditingReport?.id || (window.crypto.randomUUID ? window.crypto.randomUUID() : `r-${Date.now()}`),
      player_id: data.player_id!,
      match_id: data.match_id,
      observer_id: effectiveEditingReport?.observer_id, // Leave null for now if not UUID
      report_date: data.report_date || new Date().toISOString(),
      position_played: (data as any).position_played || undefined,
      minutes_observed: Number((data as any).minutes_observed) || 90,
      match_context: (data as any).match_context || undefined,
      observer_role: (data as any).observer_role || undefined,
      recommendation: data.recommendation || 'TRACKING',
      match_rating: Number(data.match_rating) || 3,
      technical_comment: data.technical_comment,
      tactical_comment: data.tactical_comment,
      physical_comment: data.physical_comment,
      mental_comment: data.mental_comment,
      strengths: typeof data.strengths === 'string' ? parseDictatedList(data.strengths) : data.strengths,
      weaknesses: typeof data.weaknesses === 'string' ? parseDictatedList(data.weaknesses) : data.weaknesses,
      key_actions: data.key_actions,
      doubts: data.doubts,
      next_step: data.next_step,
      rating_physical: Number(data.rating_physical) || 0,
      rating_technical: Number(data.rating_technical) || 0,
      rating_tactical: Number(data.rating_tactical) || 0,
      rating_mental: Number(data.rating_mental) || 0,
      custom_ratings: data.custom_ratings || [],
      created_at: effectiveEditingReport?.created_at || new Date().toISOString(),
    };

    // Inject individual attribute ratings from form into reportData so avgRating can average them
    const _INDIVIDUAL_RATING_FIELDS = [
      'rating_velo_despl','rating_acel','rating_fuerza','rating_resis','rating_agil','rating_coord',
      'rating_velo_reac','rating_poten','rating_recup_fatiga','rating_tenden_lesion',
      'rating_pase_corto','rating_pase_largo','rating_ctrl_balon','rating_tiro','rating_regate',
      'rating_conduc','rating_superf_cont','rating_despeje','rating_entrada','rating_pierna_menos',
      'rating_posic','rating_cobertura','rating_repliegue','rating_ayuda_def','rating_marcajes',
      'rating_dom_espacios','rating_vigilancias','rating_apoyos_off','rating_desmarques','rating_temporiz',
      'rating_liderazgo','rating_caracter','rating_competitiv','rating_companerismo','rating_mentalidad',
      'rating_agresividad','rating_polivalencia','rating_inteligencia','rating_comunicacion','rating_personalidad',
      'rating_juego_aereo',
    ];
    _INDIVIDUAL_RATING_FIELDS.forEach(f => {
      const v = Number((data as any)[f]);
      if (v > 0) (reportData as any)[f] = v;
    });

    // Prepare report for DB
    try {
      const cleanedReport = await prepareReportForDB(reportData);
      
      let finalReportId = reportData.id;

      if (effectiveEditingReport && isValidUUID(effectiveEditingReport.id)) {
        const { error } = await supabase.from('reports').update(cleanedReport).eq('id', effectiveEditingReport.id);
        if (error) throw error;
        setReports(prev => prev.map(r => r.id === effectiveEditingReport!.id ? reportData : r));
        const reportPlayer = players.find(player => player.id === reportData.player_id);
        void recordActivity({ clientId: reportPlayer?.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'report_saved', entityType: 'informe', entityId: effectiveEditingReport.id, entityLabel: reportPlayer?.full_name || 'Informe de jugador' });
      } else {
        const { data: inserted, error } = await supabase.from('reports').insert([cleanedReport]).select();
        if (error) throw error;
        if (inserted && inserted[0]) {
          finalReportId = inserted[0].id;
          setReports(prev => [{ ...reportData, id: finalReportId }, ...prev.filter(r => r.id !== reportData.id)]);
          const reportPlayer = players.find(player => player.id === reportData.player_id);
          void recordActivity({ clientId: reportPlayer?.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'report_saved', entityType: 'informe', entityId: finalReportId, entityLabel: reportPlayer?.full_name || 'Informe de jugador' });
        } else {
          setReports(prev => [reportData, ...prev]);
        }
      }
    } catch (err: any) {
      console.error('Error saving report to Supabase:', err);
      alert('Error al guardar el informe: ' + (err.message || 'Error desconocido'));
      // We don't return here so we still try to update local state if possible, or at least player data
    }

    // 2. Update Player Profile - non-rating fields from latest report,
    //    RATING fields = average of ALL reports for this player (multi-scout fairness)
    const playerToUpdate = players.find(p => p.id === data.player_id);
    if (playerToUpdate) {
      // Pool: current report + all previous reports for this player
      const allPlayerReports = [
        reportData,
        ...reports.filter(r => r.player_id === data.player_id && r.id !== reportData.id),
      ];

      // Average only reports that have a non-zero value for the field
      const avgRating = (field: string): number => {
        const vals = allPlayerReports
          .map(r => Number((r as any)[field]) || 0)
          .filter(v => v > 0);
        if (vals.length === 0) return 0;
        return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
      };

      const updatedPlayer: Player = applyCurrentClubModel({
        ...playerToUpdate,
        short_name: data.short_name || playerToUpdate.short_name,
        competition: data.competition || playerToUpdate.competition,
        lateralidad: data.lateralidad || playerToUpdate.lateralidad,
        approximate_height: data.approximate_height ? Number(data.approximate_height) : playerToUpdate.approximate_height,
        weight_kg: data.weight_kg ? Number(data.weight_kg) : playerToUpdate.weight_kg,
        status: data.recommendation || playerToUpdate.status,
        next_step: data.next_step || playerToUpdate.next_step,

        // Fortalezas / Debilidades del resumen: nacen siempre del último informe
        strengths: reportData.strengths?.length ? reportData.strengths : playerToUpdate.strengths,
        weaknesses: reportData.weaknesses?.length ? reportData.weaknesses : playerToUpdate.weaknesses,

        // Global ratings — media de todos los informes
        rating_physical:  avgRating('rating_physical')  || playerToUpdate.rating_physical,
        rating_technical: avgRating('rating_technical') || playerToUpdate.rating_technical,
        rating_tactical:  avgRating('rating_tactical')  || playerToUpdate.rating_tactical,
        rating_mental:    avgRating('rating_mental')    || playerToUpdate.rating_mental,
        custom_ratings: data.custom_ratings || playerToUpdate.custom_ratings,

        // Físicas
        rating_velo_despl:    avgRating('rating_velo_despl')    || playerToUpdate.rating_velo_despl,
        rating_acel:          avgRating('rating_acel')          || playerToUpdate.rating_acel,
        rating_fuerza:        avgRating('rating_fuerza')        || playerToUpdate.rating_fuerza,
        rating_resis:         avgRating('rating_resis')         || playerToUpdate.rating_resis,
        rating_agil:          avgRating('rating_agil')          || playerToUpdate.rating_agil,
        rating_coord:         avgRating('rating_coord')         || playerToUpdate.rating_coord,
        rating_velo_reac:     avgRating('rating_velo_reac')     || playerToUpdate.rating_velo_reac,
        rating_poten:         avgRating('rating_poten')         || playerToUpdate.rating_poten,
        rating_recup_fatiga:  avgRating('rating_recup_fatiga')  || playerToUpdate.rating_recup_fatiga,
        rating_tenden_lesion: avgRating('rating_tenden_lesion') || playerToUpdate.rating_tenden_lesion,

        // Técnicas
        rating_pase_corto:  avgRating('rating_pase_corto')  || playerToUpdate.rating_pase_corto,
        rating_pase_largo:  avgRating('rating_pase_largo')  || playerToUpdate.rating_pase_largo,
        rating_ctrl_balon:  avgRating('rating_ctrl_balon')  || playerToUpdate.rating_ctrl_balon,
        rating_tiro:        avgRating('rating_tiro')        || playerToUpdate.rating_tiro,
        rating_regate:      avgRating('rating_regate')      || playerToUpdate.rating_regate,
        rating_conduc:      avgRating('rating_conduc')      || playerToUpdate.rating_conduc,
        rating_superf_cont: avgRating('rating_superf_cont') || playerToUpdate.rating_superf_cont,
        rating_despeje:     avgRating('rating_despeje')     || playerToUpdate.rating_despeje,
        rating_entrada:     avgRating('rating_entrada')     || playerToUpdate.rating_entrada,
        rating_pierna_menos:avgRating('rating_pierna_menos')|| playerToUpdate.rating_pierna_menos,

        // Tácticas
        rating_posic:        avgRating('rating_posic')        || playerToUpdate.rating_posic,
        rating_cobertura:    avgRating('rating_cobertura')    || playerToUpdate.rating_cobertura,
        rating_repliegue:    avgRating('rating_repliegue')    || playerToUpdate.rating_repliegue,
        rating_ayuda_def:    avgRating('rating_ayuda_def')    || playerToUpdate.rating_ayuda_def,
        rating_marcajes:     avgRating('rating_marcajes')     || playerToUpdate.rating_marcajes,
        rating_dom_espacios: avgRating('rating_dom_espacios') || playerToUpdate.rating_dom_espacios,
        rating_vigilancias:  avgRating('rating_vigilancias')  || playerToUpdate.rating_vigilancias,
        rating_apoyos_off:   avgRating('rating_apoyos_off')   || playerToUpdate.rating_apoyos_off,
        rating_desmarques:   avgRating('rating_desmarques')   || playerToUpdate.rating_desmarques,
        rating_temporiz:     avgRating('rating_temporiz')     || playerToUpdate.rating_temporiz,

        // Cognitivas
        rating_liderazgo:    avgRating('rating_liderazgo')    || playerToUpdate.rating_liderazgo,
        rating_caracter:     avgRating('rating_caracter')     || playerToUpdate.rating_caracter,
        rating_competitiv:   avgRating('rating_competitiv')   || playerToUpdate.rating_competitiv,
        rating_companerismo: avgRating('rating_companerismo') || playerToUpdate.rating_companerismo,
        rating_mentalidad:   avgRating('rating_mentalidad')   || playerToUpdate.rating_mentalidad,
        rating_agresividad:  avgRating('rating_agresividad')  || playerToUpdate.rating_agresividad,
        rating_polivalencia: avgRating('rating_polivalencia') || playerToUpdate.rating_polivalencia,
        rating_inteligencia: avgRating('rating_inteligencia') || playerToUpdate.rating_inteligencia,
        rating_comunicacion: avgRating('rating_comunicacion') || playerToUpdate.rating_comunicacion,
        rating_personalidad: avgRating('rating_personalidad') || playerToUpdate.rating_personalidad,

        // Específicas
        rating_juego_aereo: avgRating('rating_juego_aereo') || playerToUpdate.rating_juego_aereo,

        updated_at: new Date().toISOString()
      });

      setPlayers(prev => prev.map(p => p.id === updatedPlayer.id ? updatedPlayer : p));
      if (selectedPlayer?.id === updatedPlayer.id) {
        setSelectedPlayer(updatedPlayer);
      }

      // Persist Player update using the proper cleaning helper
      try {
        const cleanedPlayer = await preparePlayerForDB(updatedPlayer);
        if (isValidUUID(updatedPlayer.id)) {
          const { error } = await supabase.from('players').update(cleanedPlayer).eq('id', updatedPlayer.id);
          if (error) console.error('Error updating player from report:', error);
        } else {
          console.warn('Cannot update player in Supabase because ID is not a UUID:', updatedPlayer.id);
        }
      } catch (err) {
        console.error('Failed to persist player update in report save:', err);
      }
    }

    navigateToTab('reports');
    setReportToCreate(null);
    setEditingReport(null);
  };

  // Nota de campo rápida desde la ficha del jugador: crea un informe mínimo
  // (solo texto) que se suma al listado de "Notas de campo" sin pasar por el modal de informe.
  const handleAddFieldNote = async (playerId: string, text: string, score?: number) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const now = new Date().toISOString();
    const reusableReport = findReusableReport({
      player_id: playerId,
      report_date: now,
    });
    const nextTechnicalComment = reusableReport?.technical_comment
      ? `${reusableReport.technical_comment}\n\n${trimmed}`
      : trimmed;

    const newNote = {
      ...(reusableReport || {}),
      id: reusableReport?.id || (window.crypto.randomUUID ? window.crypto.randomUUID() : `r-${Date.now()}`),
      player_id: playerId,
      report_date: reusableReport?.report_date || now,
      minutes_observed: reusableReport?.minutes_observed || 90,
      recommendation: reusableReport?.recommendation || 'TRACKING',
      match_rating: score ?? reusableReport?.match_rating ?? 0,
      technical_comment: nextTechnicalComment,
      strengths: reusableReport?.strengths || [],
      weaknesses: reusableReport?.weaknesses || [],
      custom_ratings: reusableReport?.custom_ratings || [],
      created_at: reusableReport?.created_at || now,
    } as unknown as Report;

    setReports(prev => reusableReport
      ? prev.map(report => report.id === reusableReport.id ? newNote : report)
      : [newNote, ...prev]);

    try {
      const cleaned = await prepareReportForDB(newNote);
      const query = reusableReport && isValidUUID(reusableReport.id)
        ? supabase.from('reports').update(cleaned).eq('id', reusableReport.id).select()
        : supabase.from('reports').insert([cleaned]).select();
      const { data, error } = await query;
      if (error) {
        console.error('Error saving field note:', error);
        alert('Error al guardar la nota de campo: ' + error.message);
      } else if (data && data[0]) {
        setReports(prev => reusableReport
          ? prev.map(report => report.id === reusableReport.id ? data[0] as Report : report)
          : [data[0] as Report, ...prev.filter(r => r.id !== newNote.id)]);
        const notePlayer = players.find(player => player.id === playerId);
        void recordActivity({ clientId: notePlayer?.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'report_saved', entityType: 'informe', entityId: data[0].id, entityLabel: notePlayer?.full_name || 'Nota de campo' });
      }
    } catch (err) {
      console.error('Error saving field note:', err);
    }
  };

  // Editar/corregir el texto y el score de una nota de campo ya guardada
  const handleUpdateFieldNote = async (reportId: string, text: string, score?: number) => {
    const trimmed = text.trim();
    setReports(prev => prev.map(r => r.id === reportId ? { ...r, technical_comment: trimmed, match_rating: score ?? r.match_rating } : r));

    if (!isValidUUID(reportId)) return;
    const { error } = await supabase.from('reports').update({ technical_comment: trimmed, match_rating: score }).eq('id', reportId);
    if (error) {
      console.error('Error updating field note:', error);
      alert('Error al actualizar la nota de campo: ' + error.message);
    }
  };

  // Borrar una nota de campo
  const handleDeleteFieldNote = async (reportId: string) => {
    setReports(prev => prev.filter(r => r.id !== reportId));
    if (!isValidUUID(reportId)) return;
    const { error } = await supabase.from('reports').delete().eq('id', reportId);
    if (error) {
      console.error('Error deleting field note:', error);
      alert('Error al borrar la nota de campo: ' + error.message);
    }
  };

  const detectVideoPlatform = (url: string): string => {
    if (/youtube\.com|youtu\.be/.test(url)) return 'YOUTUBE';
    if (/vimeo\.com/.test(url)) return 'VIMEO';
    return 'OTHER';
  };

  const handleAddVideo = async (videoData: Partial<Video>) => {
    const videoToInsert = {
      player_id: videoData.player_id!,
      match_id: videoData.match_id || null,
      url: videoData.url!,
      platform: detectVideoPlatform(videoData.url || ''),
      title: videoData.title || 'Vídeo Scouting',
      description: videoData.description || null,
      is_key: videoData.is_key || false,
      pending_review: true,
    };

    // Insertar en Supabase y dejar que genere el UUID
    const { data, error } = await supabase.from('videos').insert([videoToInsert]).select().single();

    const newVideo: Video = {
      id: data?.id || crypto.randomUUID(),
      ...videoToInsert,
      created_at: data?.created_at || new Date().toISOString(),
    };

    if (error) console.error('Error guardando vídeo:', error);
    if (!error && data) {
      const videoPlayer = players.find(player => player.id === videoData.player_id);
      void recordActivity({ clientId: videoPlayer?.owner_club_id || effectiveClubId, actorId: userId, actorName: userProfile?.full_name || userProfile?.email || 'Usuario', eventType: 'video_saved', entityType: 'vídeo', entityId: data.id, entityLabel: videoToInsert.title });
    }

    setVideos(prev => [newVideo, ...prev]);
    setPlayers(prev => prev.map(p => p.id === videoData.player_id ? { ...p, has_video: true } : p));
  };

  const handleDeleteVideo = async (videoId: string) => {
    setVideos(prev => prev.filter(v => v.id !== videoId));
    await supabase.from('videos').delete().eq('id', videoId);
  };

  const playerDetailProps = useMemo(() => {
    if (!selectedPlayer) return null;
    if (userRole === 'ENTREN' && !scopedPlayers.some(p => p.id === selectedPlayer.id)) return null;
    return {
      player: players.find(p => p.id === selectedPlayer.id) || selectedPlayer,
      reports: reports.filter(r => r.player_id === selectedPlayer.id),
      matches: matches.filter(m => (m.observed_players_ids || []).includes(selectedPlayer.id)),
      videos: videos.filter(v => v.player_id === selectedPlayer.id),
      history: buildPlayerHistoryFromTimestamps(players.find(p => p.id === selectedPlayer.id) || selectedPlayer)
    };
  }, [selectedPlayer, players, reports, matches, videos, userRole, scopedPlayers]);

  const matchDetailProps = useMemo(() => {
    if (!selectedMatch) return null;
    return {
      match: selectedMatch,
      players: scopedPlayers.filter(p => p && (selectedMatch.observed_players_ids || []).includes(p.id)),
      reports: scopedReports.filter(r => r.match_id === selectedMatch.id),
      videos: scopedVideos.filter(v => v.match_id === selectedMatch.id)
    };
  }, [selectedMatch, scopedPlayers, scopedReports, scopedVideos]);

  const renderContent = () => {
    if (activeTab === 'player_detail' && selectedPlayer && playerDetailProps) {
      return <PlayerDetail
        player={playerDetailProps.player}
        reports={playerDetailProps.reports}
        matches={playerDetailProps.matches}
        videos={playerDetailProps.videos}
        history={playerDetailProps.history}
        initialTab={selectedPlayerTab}
        userRole={userRole}
        userId={userId}
        canPrint={canPrint}
        canViewInsertionAuthor={canViewInsertionAuthor}
        onBack={goBack}
        onDelete={() => handleDeletePlayer(selectedPlayer.id)}
        onEdit={() => handleEditPlayer(selectedPlayer)}
        onCreateReport={() => handleCreateReport(selectedPlayer.id)}
        onEditReport={handleEditReport}
        onAddVideo={(v) => handleAddVideo({ ...v, player_id: selectedPlayer.id })}
        onDeleteVideo={handleDeleteVideo}
        onUpdatePlayer={handleUpdatePlayer}
        onPlayerPatched={patch => handlePlayerPatched(selectedPlayer.id, patch)}
        onAddFieldNote={(text, score) => handleAddFieldNote(selectedPlayer.id, text, score)}
        onUpdateFieldNote={handleUpdateFieldNote}
        onDeleteFieldNote={handleDeleteFieldNote}
      />;
    }

    if (activeTab === 'match_detail' && selectedMatch && matchDetailProps) {
      return <MatchDetail 
        match={matchDetailProps.match}
        players={matchDetailProps.players}
        reports={matchDetailProps.reports}
        videos={matchDetailProps.videos}
        onBack={goBack}
        onEdit={() => { setEditingMatch(selectedMatch); setIsNewMatchOpen(true); }}
        onDelete={() => handleDeleteMatch(selectedMatch)}
        onSaveAnalysis={analysis => handleSaveMatchAnalysis(selectedMatch.id, analysis)}
        onAnalysisDirtyChange={handleAnalysisDirtyChange}
        canPrint={canPrint}
        onAddPlayer={() => setIsQuickAddOpen(true)}
        onLinkPlayer={() => setIsLinkPlayerOpen(true)}
        onUnlinkPlayer={handleUnlinkPlayerFromMatch}
        onCreateReport={(pId) => handleCreateReport(pId, selectedMatch.id)}
        onAddVideo={(v) => handleAddVideo({ ...v, match_id: selectedMatch.id })}
        onSelectPlayer={handleSelectPlayer}
      />;
    }

    if (activeTab === 'club_detail' && selectedClub) {
      return (
        <ClubDetail
          clubName={selectedClub}
          ownerClubId={effectiveClubId}
          canDelete={userRole === 'SUPERADMIN'}
          onViewPlayers={(clubName, category) => {
            setPlayerClubFilter(clubName);
            setPlayerCategoryFilter(category);
            setPlayerStatusFilter(undefined);
            setPlayerOwnershipFilter(undefined);
            playerListStateRef.current = undefined;
            navigateToTab('players');
          }}
          onBack={goBack}
        />
      );
    }

    if (activeTab === 'report_form') {
      return <ReportForm
        initialPlayerId={reportToCreate?.playerId}
        initialMatchId={reportToCreate?.matchId}
        initialMode={reportToCreate?.mode}
        initialReport={editingReport}
        players={scopedPlayers}
        matches={matches}
        userRole={userRole}
        userId={userId}
        onSave={handleSaveReport}
        onCancel={() => {
          goBack();
        }}
      />;
    }

    switch (activeTab) {
      case 'dashboard':
        return <Dashboard
          onSelectPlayer={handleSelectPlayer}
          onSelectMatch={handleSelectMatch}
          onTabChange={navigateToTab}
          onNavigatePlayers={navigateToPlayersFromDashboard}
          players={scopedPlayers}
          matches={matches}
          reports={scopedReports}
          videos={scopedVideos}
          client={client}
          ownClubNames={ownClubNames}
        />;
      case 'players':
        return <PlayerList
          key={`${playerClubFilter ?? 'all'}-${playerStatusFilter ?? 'all'}-${playerCategoryFilter ?? 'all'}-${playerOwnershipFilter ?? 'all'}`}
          players={scopedPlayers}
          onSelectPlayer={handleSelectPlayer}
          onNewPlayer={() => setIsQuickAddOpen(true)}
          initialClubFilter={playerClubFilter}
          initialStatusFilter={playerStatusFilter}
          initialCategoryFilter={playerCategoryFilter}
          initialOwnershipFilter={playerOwnershipFilter}
          savedState={playerListStateRef.current}
          onStateChange={handlePlayerListStateChange}
          ownClubNames={ownClubNames}
          canPrint={canPrint}
          client={client}
          linkedPlayersCount={linkedPlayersCount}
          externalSync={externalSync}
          onSyncExternal={handleSyncAllExternal}
        />;
      case 'teams':
        return (
          <ClubList
            ownerClubId={effectiveClubId}
            onSelectClub={(name) => {
              setSelectedClub(name);
              navigateToTab('club_detail');
            }}
            onViewPlayers={(clubName) => {
              setPlayerClubFilter(clubName);
              setPlayerCategoryFilter(undefined);
              setPlayerStatusFilter(undefined);
              setPlayerOwnershipFilter(undefined);
              playerListStateRef.current = undefined;
              navigateToTab('players');
            }}
          />
        );
      case 'matches':
        return <MatchList
          matches={matches}
          onSelectMatch={handleSelectMatch}
          onNewMatch={() => setIsNewMatchOpen(true)}
        />;
      case 'reports':
        return <ReportList
          reports={scopedReports}
          players={scopedPlayers}
          matches={matches}
          onNewReport={(mode) => handleCreateReport(undefined, undefined, mode)}
          onEditReport={handleEditReport}
          onDeleteReport={handleDeleteReport}
          onMergeReports={handleMergeReports}
          onSelectPlayer={handleSelectPlayer}
          userRole={userRole}
          userId={userId}
        />;
      case 'comparativas':
        return <Comparativas players={scopedPlayers} userRole={userRole} canPrint={canPrint} />;
      case 'mbt':
        return <MyBestTeam players={scopedPlayers} onSelectPlayer={handleSelectPlayer} />;
      case 'settings':
      case 'users':
        return <SettingsPanel
          userRole={userRole}
          client={client}
          initialWeights={clubModelWeights}
          onWeightsSaved={handleClubModelWeightsSaved}
        />;
      case 'platform':
        return userRole === 'SUPERADMIN' ? (
          <PlatformAdmin
            onViewClub={(id) => { setViewAsClubId(id); navigateToTab('settings'); }}
            onPlayersImported={handlePlayersImported}
          />
        ) : null;
      default:
        return <Dashboard
          onSelectPlayer={handleSelectPlayer}
          onSelectMatch={handleSelectMatch}
          onTabChange={navigateToTab}
          onNavigatePlayers={navigateToPlayersFromDashboard}
          players={scopedPlayers}
          matches={matches}
          reports={scopedReports}
          videos={scopedVideos}
          client={client}
          ownClubNames={ownClubNames}
        />;
    }
  };

  if (authLoading || (userProfile && userProfile.user_id !== sessionUser?.id)) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (profileError || (userProfile && !userProfile.active)) {
    return <div className="min-h-screen bg-slate-950 flex flex-col gap-4 items-center justify-center text-slate-200 p-6">
      <p>{profileError || 'Tu acceso está desactivado. Contacta con el administrador.'}</p>
      <button onClick={handleLogout} className="text-emerald-400">Cerrar sesión</button>
    </div>;
  }
  if (!userProfile) {
    return <LoginPage />;
  }

  const clubCssVars = {
    '--club-primary': client?.primary_color || '#10b981',
    '--club-secondary': client?.secondary_color || '#0f172a',
    '--club-tertiary': client?.tertiary_color || '#f59e0b',
  } as CSSProperties;

  return (
    <div key={`${userId}:${effectiveClubId}:${userRole}:${userProfile.category_ids?.join(',')}`} className="min-h-screen bg-slate-950 flex text-slate-200 selection:bg-emerald-500/30" style={clubCssVars}>
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab === 'players') { setPlayerClubFilter(undefined); setPlayerStatusFilter(undefined); setPlayerCategoryFilter(undefined); setPlayerOwnershipFilter(undefined); playerListStateRef.current = undefined; }
          navigateToTab(tab);
        }}
        role={userRole}
        userProfile={userProfile}
        client={client}
        allClients={allClients}
        viewAsClubId={effectiveClubId}
        onChangeViewAsClub={id => { if (confirmLeavingAnalysis()) setViewAsClubId(id); }}
        onLogout={handleLogout}
        linkedPlayersCount={linkedPlayersCount}
        externalSync={externalSync}
        onSyncExternal={handleSyncAllExternal}
      />
      
      <main className="flex-1 min-w-0 flex flex-col lg:h-screen bg-dot-pattern">
        <header className="border-b border-slate-800/80 flex flex-col bg-slate-950/60 backdrop-blur-xl sticky top-0 z-30">
          <div className="h-16 flex items-center justify-between px-4 md:px-8 lg:px-10 shrink-0">
            {/* Izquierda: breadcrumb */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={goBack}
                disabled={tabHistory.current.length === 0}
                aria-label="Volver a la pantalla anterior"
                title="Volver a la pantalla anterior"
                className="w-10 h-10 shrink-0 flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition-colors hover:border-emerald-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowLeft size={18} />
              </button>
               <div className="flex items-center gap-2.5 lg:hidden min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center font-black text-slate-950 italic shadow-lg shadow-emerald-500/20 shrink-0">U</div>
                  {userRole === 'SUPERADMIN' && allClients && allClients.length > 0 ? (
                    <select
                      value={effectiveClubId ?? ''}
                      onChange={(e) => { if (confirmLeavingAnalysis()) setViewAsClubId(e.target.value); }}
                      className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-[11px] font-black text-slate-200 outline-none focus:border-emerald-500/60 min-w-0 max-w-[160px] truncate"
                    >
                      {allClients.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  ) : (
                    <h2 className="text-xs font-black uppercase tracking-widest text-slate-100 italic leading-none">U.D. Santa Mariña</h2>
                  )}
               </div>
               <div className="hidden lg:flex items-center gap-3">
                  <div className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded text-[9px] font-black text-slate-500 uppercase tracking-widest">Sistema</div>
                  <div className="text-slate-800">/</div>
                  <span className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.2em]">{activeTab}</span>
               </div>
            </div>
            {/* Centro: seguimiento activo */}
            <div className="flex items-center gap-2 px-4 py-1.5 bg-slate-900 border border-slate-800 rounded-2xl text-[10px] font-black uppercase tracking-widest hidden sm:flex"
              title={dbConnected === null ? 'Conectando...' : dbConnected ? 'Supabase conectado' : 'Sin conexión a base de datos'}
            >
              <div className={`w-1.5 h-1.5 rounded-full ${
                dbConnected === null ? 'bg-amber-400 animate-pulse' :
                dbConnected ? 'bg-emerald-500 animate-pulse' :
                'bg-rose-500'
              }`} />
              <span className={dbConnected === false ? 'text-rose-400' : dbConnected === null ? 'text-amber-400' : 'text-slate-500'}>
                {dbConnected === null ? 'Conectando...' : dbConnected ? 'Seguimiento Activo' : 'Sin Conexión'}
              </span>
            </div>
            {/* Derecha: avatar */}
            <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center font-black text-slate-100 italic cursor-pointer hover:border-emerald-500/50 transition-all shadow-inner">
              AS
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-8 lg:p-10 pb-28 lg:pb-10">
          <div className="max-w-7xl mx-auto">
            <Suspense fallback={
              <div className="flex items-center justify-center py-20">
                <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
              </div>
            }>
              {renderContent()}
            </Suspense>
          </div>
        </div>

        <button
          onClick={() => setIsQuickAddOpen(true)}
          className="lg:hidden fixed bottom-20 right-5 w-14 h-14 bg-emerald-600 text-slate-900 rounded-full shadow-2xl shadow-emerald-500/30 flex items-center justify-center z-40 active:scale-95 transition-transform"
        >
          <Plus size={28} strokeWidth={3} />
        </button>
      </main>

      <Suspense fallback={null}>
        {isQuickAddOpen && (
          <QuickAddModal
            isOpen={isQuickAddOpen}
            onClose={() => {
              setIsQuickAddOpen(false);
              setEditingPlayer(null);
            }}
            onSave={handleSavePlayer}
            initialData={editingPlayer}
            matches={matches}
            currentMatchId={selectedMatch?.id}
            clubs={allClubNames}
          />
        )}

        {isLinkPlayerOpen && (
          <LinkPlayerModal
            isOpen={isLinkPlayerOpen}
            onClose={() => setIsLinkPlayerOpen(false)}
            allPlayers={scopedPlayers}
            alreadyLinkedIds={selectedMatch?.observed_players_ids || []}
            onLink={handleLinkPlayerToMatch}
          />
        )}

        {isNewMatchOpen && (
          <NewMatchModal
            isOpen={isNewMatchOpen}
            onClose={() => { setIsNewMatchOpen(false); setEditingMatch(null); }}
            onSave={handleSaveMatch}
            clubs={allClubNames}
            match={editingMatch || undefined}
          />
        )}
      </Suspense>
    </div>
  );
}
