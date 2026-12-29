import { WeekStrip } from './WeekStrip';
import { AgendaViewSheet, CALENDAR_VIEWS, type CalendarView } from './FloatingViewBar';
import { MonthCalendar } from './MonthCalendar';
import { MobileAgendaHeader } from './MobileAgendaHeader';
import { memo, useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Clock, User, Scissors, Plus, AlertTriangle, GripVertical, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getBusinessNowTime, getBusinessTodayString } from '@/lib/timezone';
import { indexAppointmentsByDay } from '@/lib/appointments/agenda-cache-utils';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  HORA_INICIO,
  HORA_FIN,
  TOTAL_HORAS,
  MIN_HEIGHT,
  MIN_HOUR_HEIGHT,
  DEFAULT_HOUR_HEIGHT,
  MAX_HOUR_HEIGHT,
  TOUCH_LONG_PRESS_MS,
  TOUCH_MOVE_THRESHOLD,
  MOUSE_MOVE_THRESHOLD,
  CITA_MOVE_LONG_PRESS_MS,
  CITA_MOVE_MOUSE_THRESHOLD,
  MIN_APPOINTMENT_MINUTES,
  yToMinutes,
  minutesToY,
  minutesToTimeStr,
  timeStrToMinutes,
  formatTime12h,
  minutesToLabel,
  checkOverlap,
  isCitaEditable,
} from '@/lib/calendar-drag-utils';
import { formatCalendarDate, getAppointmentDateString, parseCalendarDate } from '@/lib/calendar-date-utils';
import { getCalendarSwipeOffset, type CalendarSwipeStart } from '@/lib/calendar-swipe';
import { useBrowserNotifications } from '@/hooks/use-browser-notifications';
import type {
  AppointmentCalendarProps,
  CalendarAppointment,
  CalendarEmployee,
  MoveState,
  ProvisionalDragRef,
  ProvisionalSlot,
  ResizeState,
  SnackbarState,
} from './appointment-calendar-types';

const DIAS_SEMANA_ABR = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const CALENDAR_VIEW_STORAGE_KEY = 'novacita_calendar_view';

export const AppointmentCalendar = memo(function AppointmentCalendar({
  citas,
  empleados,
  filtroEmpleado,
  onEmployeeChange,
  createDisabled,
  scope,
  user,
  onEditCita,
  onViewCita,
  onSlotClick,
  onMoveCita,
  localCitaOverrides = {},
  selectedDateStr,
  setSelectedDateStr,
  onCreateCita,
  mobileToolbar,
  isLoading = false,
  isBackgroundSyncing = false,
  isModalOpen,
  onWorkspaceViewChange,
  canSeeAll = false,
  onScopeChange,
  onOpenMobileMenu,
}: AppointmentCalendarProps) {
  const isMobile = useIsMobile();
  const [vista, setVista] = useState<CalendarView>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY);
        if (saved === 'dia' || saved === '3dias' || saved === 'semana' || saved === 'mes' || saved === 'calendario') {
          return saved;
        }
      } catch {}
      // Decision 1.A: en móvil arranca en Vista Mes por defecto; en escritorio en Semana.
      if (window.innerWidth < 768) return 'mes';
    }
    return 'semana';
  });
  const [viewSheetOpen, setViewSheetOpen] = useState(false);
  const [showNowJump, setShowNowJump] = useState(false);
  const showNowJumpRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const [businessNow, setBusinessNow] = useState('');
  const [hoveredSlot, setHoveredSlot] = useState<{ dayStr: string; empleadoId: string; top: number; timeLabel: string } | null>(null);
  const [provisionalSlot, setProvisionalSlot] = useState<ProvisionalSlot | null>(null);

  // Estado para cita seleccionada (muestra handles de resize)
  const [selectedCitaId, setSelectedCitaId] = useState<string | null>(null);

  // Ghost visual durante MOVIMIENTO de cita existente
  const [moveGhost, setMoveGhost] = useState<{
    topPx: number;
    heightPx: number;
    dayStr: string;
    empleadoId: string;
    startLabel: string;
    endLabel: string;
    isOverlap: boolean;
    catColor: string;
  } | null>(null);

  // Ghost visual durante RESIZE
  const [resizeGhost, setResizeGhost] = useState<{
    topPx: number;
    heightPx: number;
    dayStr: string;
    empleadoId: string;
    startLabel: string;
    endLabel: string;
    durationMin: number;
  } | null>(null);

  // Snackbar de deshacer
  const [snackbar, setSnackbar] = useState<SnackbarState>({
    visible: false,
    message: '',
    citaId: '',
    previousSnapshot: { fecha: '', hora: '', duracion: 0, empleadoId: '', clientUpdatedAt: '' },
    timerId: null,
  });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const hasInitialScrollRef = useRef(false);
  const dateSwipeStartRef = useRef<CalendarSwipeStart | null>(null);
  const swipeScrollEdgeRef = useRef<'start' | 'end' | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const longPressPendingRef = useRef<boolean>(false);
  const mousePendingRef = useRef<boolean>(false);

  // ─── Máquina de Estados de Interacción Explosiva (PROMPT 5) ─────────────────
  type CalendarInteractionState =
    | 'idle'
    | 'scrolling'
    | 'selecting'
    | 'moving-selection'
    | 'moving-appointment'
    | 'resizing-start'
    | 'resizing-end'
    | 'pinch-zooming';

  const interactionStateRef = useRef<CalendarInteractionState>('idle');

  const isStateIdleOr = useCallback((...allowedStates: CalendarInteractionState[]) => {
    return (
      interactionStateRef.current === 'idle' ||
      allowedStates.includes(interactionStateRef.current)
    );
  }, []);

  // ─── Estado de Zoom Vertical Interno y Persistencia ────────────────────────
  const [hourHeight, setHourHeight] = useState<number>(DEFAULT_HOUR_HEIGHT);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('novacita_calendar_hour_height');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= MIN_HOUR_HEIGHT && parsed <= MAX_HOUR_HEIGHT) {
          setHourHeight(parsed);
        }
      }
    }
  }, []);

  const updateHourHeight = useCallback((newHeight: number) => {
    const clamped = Math.min(MAX_HOUR_HEIGHT, Math.max(MIN_HOUR_HEIGHT, Math.round(newHeight)));
    setHourHeight(clamped);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('novacita_calendar_hour_height', String(clamped));
      } catch {}
    }
  }, []);

  // Notificaciones de escritorio y audio nativo
  const { requestPermission } = useBrowserNotifications(citas);

  // Solicitar permiso de notificaciones al montar la pantalla
  useEffect(() => {
    requestPermission();
  }, [requestPermission]);

  // Atajos de teclado rápidos (N = Nueva cita, Ctrl+K = Buscar)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignorar si se está escribiendo en un input, textarea o contenido editable
      const target = e.target as HTMLElement;
      if (isModalOpen || target?.closest('[role="dialog"]')) return;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const searchInput = document.querySelector('input[type="search"], input[placeholder*="Buscar"], input[placeholder*="buscar"]') as HTMLInputElement;
        if (searchInput) {
          searchInput.focus();
        }
      } else if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        onSlotClick({
          date: selectedDateStr,
          time: '09:00',
          empleadoId: filtroEmpleado || (scope === 'mine' ? user?.id : empleados[0]?.id) || '',
          durationMinutes: 30,
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSlotClick, selectedDateStr, filtroEmpleado, empleados, scope, user?.id, isModalOpen]);

  // Ref de estado de interacción del bloque PROVISIONAL (creación / movimiento / resize)
  const provisionalDragRef = useRef<ProvisionalDragRef>({
    active: false,
    mode: 'create',
    dayStr: '',
    empleadoId: '',
    originalDayStr: '',
    originalEmpleadoId: '',
    originalStartMin: 0,
    originalEndMin: 0,
    startMinutes: 0,
    grabOffsetY: 0,
    pointerId: -1,
    startX: 0,
    startY: 0,
    pointerType: '',
    targetCol: null,
    pending: false,
    wasDragged: false,
  });

  // Ref de estado de MOVIMIENTO de cita
  const moveRef = useRef<MoveState>({
    active: false,
    citaId: '',
    cita: null,
    originalDayStr: '',
    originalEmpleadoId: '',
    originalStartMin: 0,
    currentDayStr: '',
    currentEmpleadoId: '',
    currentStartMin: 0,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    pointerType: '',
    grabOffsetY: 0,
    targetEl: null,
    pending: false,
  });

  // Ref de estado de RESIZE
  const resizeRef = useRef<ResizeState>({
    active: false,
    citaId: '',
    cita: null,
    handle: 'bottom',
    originalStartMin: 0,
    originalEndMin: 0,
    currentStartMin: 0,
    currentEndMin: 0,
    dayStr: '',
    empleadoId: '',
    pointerId: -1,
    targetEl: null,
  });

  // Long-press timer para movimiento de cita
  const citaLongPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  // "Pending mouse" para movimiento de cita (igual que el drag de creación)
  const citaMousePendingRef = useRef<boolean>(false);

  const fechaBase = useMemo(() => parseCalendarDate(selectedDateStr), [selectedDateStr]);

  const activeMobileEmpId = filtroEmpleado || 'all';
  const setActiveMobileEmpId = (id: string) => onEmployeeChange?.(id === 'all' ? '' : id);

  useEffect(() => {
    const refreshCurrentTime = () => setBusinessNow(getBusinessNowTime());
    refreshCurrentTime();
    const timer = window.setInterval(refreshCurrentTime, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // ─── Permisos de edición ─────────────────────────────────────────────────────
  const canMoveToOtherEmployee = useCallback((): boolean => {
    if (!user) return false;
    if (user.rol === 'ADMIN' || user.rol === 'TECH_SUPPORT') return true;
    // EMPLEADO solo puede mover sus propias citas pero NO reasignar a otro
    return false;
  }, [user]);

  const canMoveCita = useCallback((cita: CalendarAppointment): boolean => {
    if (!user) return false;
    if (!isCitaEditable(cita.estado)) return false;
    if (user.rol === 'ADMIN' || user.rol === 'TECH_SUPPORT') return true;
    if (user.rol === 'EMPLEADO' && cita.empleado_id === user.id) return true;
    return false;
  }, [user]);

  // Filtrar empleados según el rol y filtros del admin/scope
  const empleadosBase = useMemo(() => {
    const isEligible = (employee: CalendarEmployee) =>
      (employee.activo ?? true) && (employee.esAgendable ?? true) && employee.rol !== 'TECH_SUPPORT';
    if (user?.rol === 'EMPLEADO' || scope === 'mine') {
      return empleados.filter((e) => e.id === user?.id && isEligible(e));
    }
    return empleados.filter(isEligible);
  }, [empleados, filtroEmpleado, user, scope]);

  const empleadosColumnas = useMemo(() => {
    if (activeMobileEmpId !== 'all' && empleadosBase.some(e => e.id === activeMobileEmpId)) {
      return empleadosBase.filter(e => e.id === activeMobileEmpId);
    }
    return empleadosBase;
  }, [empleadosBase, activeMobileEmpId]);

  // Obtener rango de días según la vista seleccionada
  const diasAMostrar = useMemo(() => {
    const dias: Date[] = [];
    if (vista === 'dia') {
      dias.push(new Date(fechaBase));
    } else if (vista === '3dias') {
      for (let i = 0; i < 3; i++) {
        const d = new Date(fechaBase);
        d.setDate(fechaBase.getDate() + i);
        dias.push(d);
      }
    } else if (vista === 'semana') {
      for (let i = 0; i < 7; i++) {
        const temp = new Date(fechaBase);
        temp.setDate(fechaBase.getDate() + i);
        dias.push(temp);
      }
    }
    return dias;
  }, [fechaBase, vista]);

  const daysInCurrentView = vista === 'dia' ? 1 : vista === '3dias' ? 3 : 7;
  const gridAnimationRef = useRef<HTMLDivElement>(null);
  const cambiarFecha = (offset: number) => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gridAnimationRef.current?.animate([{ transform: `translateX(${offset > 0 ? 24 : -24}px)`, opacity: 0.6 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 250, easing: 'ease-out' });
    }
    const nuevaFecha = new Date(fechaBase);
    nuevaFecha.setDate(fechaBase.getDate() + offset);
    setSelectedDateStr(formatCalendarDate(nuevaFecha));
  };

  const handleDateSwipeStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    const container = event.currentTarget;
    dateSwipeStartRef.current = event.touches.length === 1 && touch && !moveRef.current.active && !resizeRef.current.active && !provisionalDragRef.current.active
      ? {
        x: touch.clientX,
        y: touch.clientY,
        scrollLeft: container.scrollLeft,
        maxScrollLeft: Math.max(0, container.scrollWidth - container.clientWidth),
      }
      : null;
  };

  const handleDateSwipeEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = dateSwipeStartRef.current;
    const touch = event.changedTouches[0];
    dateSwipeStartRef.current = null;
    if (!start || !touch || moveRef.current.active || resizeRef.current.active || provisionalDragRef.current.active) return;

    const offset = getCalendarSwipeOffset(start, touch.clientX, touch.clientY, daysInCurrentView);
    if (!offset) return;
    swipeScrollEdgeRef.current = start.maxScrollLeft > 2 && offset > 0 ? 'end' : 'start';
    cambiarFecha(offset);
  };

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollLeft = swipeScrollEdgeRef.current === 'end'
        ? container.scrollWidth - container.clientWidth
        : 0;
    }
    swipeScrollEdgeRef.current = null;
  }, [selectedDateStr, vista]);

  // Generar lista de horas para la regla lateral
  const horasRegla = useMemo(() => {
    const lista = [];
    for (let i = HORA_INICIO; i <= HORA_FIN; i++) {
      const hStr = String(i).padStart(2, '0') + ':00';
      lista.push({
        raw: hStr,
        label: formatTime12h(hStr),
      });
    }
    return lista;
  }, []);

  const todayStr = useMemo(() => getBusinessTodayString(), [businessNow]);

  const allowedEmployeeIds = useMemo(
    () => new Set(empleadosColumnas.map((e) => e.id)),
    [empleadosColumnas],
  );

  // Pre-indexar en una sola pasada O(N) para Mes, WeekStrip y grilla horaria (evita .filter x 42 celdas)
  const { byDay: indexedByDay, countsByDay: appointmentCountsByDate } = useMemo(
    () => indexAppointmentsByDay(citas, localCitaOverrides, allowedEmployeeIds),
    [citas, localCitaOverrides, allowedEmployeeIds],
  );

  // Citas filtradas para los días visibles en el timeline
  const citasPorDia = useMemo(() => {
    const mapa: Record<string, CalendarAppointment[]> = {};
    diasAMostrar.forEach((dia) => {
      const diaStr = formatCalendarDate(dia);
      mapa[diaStr] = indexedByDay[diaStr] || [];
    });
    return mapa;
  }, [indexedByDay, diasAMostrar]);

  // Algoritmo de posicionamiento de bloques superpuestos (Google Calendar)
  const procesarCitasDia = useCallback((citasDia: CalendarAppointment[]) => {
    if (!citasDia || citasDia.length === 0) return [];

    const parsed = citasDia.map(cita => {
      const minInicio = timeStrToMinutes(cita.hora);
      const minFin = minInicio + (cita.duracion || 30);
      return { ...cita, minInicio, minFin };
    });

    parsed.sort((a, b) => {
      if (a.minInicio !== b.minInicio) return a.minInicio - b.minInicio;
      return b.duracion - a.duracion;
    });

    const clusters: CalendarAppointment[][] = [];
    let currentCluster: CalendarAppointment[] = [];
    let maxEnd = 0;

    parsed.forEach((cita) => {
      if (cita.minInicio >= maxEnd) {
        if (currentCluster.length > 0) clusters.push(currentCluster);
        currentCluster = [cita];
        maxEnd = cita.minFin;
      } else {
        currentCluster.push(cita);
        if (cita.minFin > maxEnd) maxEnd = cita.minFin;
      }
    });
    if (currentCluster.length > 0) clusters.push(currentCluster);

    const result: CalendarAppointment[] = [];

    clusters.forEach((cluster) => {
      const columns: CalendarAppointment[][] = [];

      cluster.forEach((cita) => {
        let colIndex = 0;
        while (true) {
          if (!columns[colIndex]) columns[colIndex] = [];
          const col = columns[colIndex];
          const lastInCol = col[col.length - 1];
          if (!lastInCol || cita.minInicio >= lastInCol.minFin) {
            col.push(cita);
            cita.colIndex = colIndex;
            break;
          }
          colIndex++;
        }
      });

      const totalColumns = columns.length;
      cluster.forEach((cita) => {
        cita.totalColumns = totalColumns;
        const minCero = HORA_INICIO * 60;
        const topPx = Math.max(0, (cita.minInicio - minCero) * (hourHeight / 60));
        const heightPx = Math.max(MIN_HEIGHT, (cita.duracion || 30) * (hourHeight / 60));
        result.push({ ...cita, topPx, heightPx });
      });
    });

    return result;
  }, [hourHeight]);

  const isUnifiedWeekMode = vista === 'semana' && empleadosColumnas.length > 1;
  // En móvil Vista Día mostramos siempre 1 línea de tiempo unificada al 100% de ancho (como el Mockup 2).
  const isUnifiedMobileDay = isMobile && vista === 'dia';

  const totalSubColumnas = useMemo(() => {
    if (isUnifiedWeekMode || isUnifiedMobileDay) return diasAMostrar.length;
    return diasAMostrar.length * Math.max(1, empleadosColumnas.length);
  }, [diasAMostrar, empleadosColumnas, isUnifiedWeekMode, isUnifiedMobileDay]);

  const minGridWidth = useMemo(() => {
    if (vista === 'dia') {
      if (isUnifiedMobileDay) return '100%';
      return totalSubColumnas > 1 ? `${Math.max(340, totalSubColumnas * 155)}px` : '100%';
    }
    if (vista === '3dias') {
      return totalSubColumnas <= 3 ? '100%' : `${Math.max(420, totalSubColumnas * 115)}px`;
    }
    return isUnifiedWeekMode ? '826px' : `${Math.max(760, totalSubColumnas * 112)}px`;
  }, [vista, totalSubColumnas, isUnifiedWeekMode, isUnifiedMobileDay]);

  const appointmentCountsByEmployee = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const dia of diasAMostrar) {
      const key = formatCalendarDate(dia);
      const dayCitas = indexedByDay[key];
      if (!dayCitas) continue;
      for (const cita of dayCitas) {
        if (cita.estado === 'CANCELADA') continue;
        counts[cita.empleado_id] = (counts[cita.empleado_id] || 0) + 1;
      }
    }
    return counts;
  }, [indexedByDay, diasAMostrar]);

  const defaultSlotEmpleadoId = useMemo(() => {
    if (activeMobileEmpId !== 'all') return activeMobileEmpId;
    if (user?.id && empleadosColumnas.some((e) => e.id === user.id)) return user.id;
    return empleadosColumnas[0]?.id || empleadosBase[0]?.id || '';
  }, [activeMobileEmpId, user?.id, empleadosColumnas, empleadosBase]);

  const updateCalendarView = useCallback((nextView: CalendarView) => {
    setVista(nextView);
    try {
      localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, nextView);
    } catch {}
  }, []);

  // Sincroniza preferencia guardada al hidratar (evita mismatch SSR y respeta 1.A en móvil).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY);
      if (saved === 'dia' || saved === '3dias' || saved === 'semana' || saved === 'mes' || saved === 'calendario') {
        setVista(saved);
      } else if (window.innerWidth < 768) {
        setVista('mes');
      }
    } catch {}
  }, []);

  const currentTimePosition = useMemo(() => {
    if (!businessNow) return null;
    const minutes = timeStrToMinutes(businessNow);
    const start = HORA_INICIO * 60;
    const end = (HORA_INICIO + TOTAL_HORAS) * 60;
    if (minutes < start || minutes > end) return null;
    return (minutes - start) * (hourHeight / 60);
  }, [businessNow, hourHeight]);

  useEffect(() => {
    if (vista === 'mes' || vista === 'calendario') return;
    if (hasInitialScrollRef.current) return;
    const frame = requestAnimationFrame(() => {
      if (!scrollContainerRef.current) return;
      scrollContainerRef.current.scrollTop = Math.max(0, (7.75 - HORA_INICIO) * hourHeight);
      hasInitialScrollRef.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [hourHeight, vista]);

  const isTodayInView = useMemo(
    () => diasAMostrar.some((day) => formatCalendarDate(day) === todayStr),
    [diasAMostrar, todayStr],
  );

  const handleGridScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollContainerRef.current;
      const shouldShow = Boolean(
        container &&
        isTodayInView &&
        currentTimePosition !== null &&
        (currentTimePosition < container.scrollTop - 60 ||
          currentTimePosition > container.scrollTop + container.clientHeight + 60),
      );
      if (showNowJumpRef.current !== shouldShow) {
        showNowJumpRef.current = shouldShow;
        setShowNowJump(shouldShow);
      }
    });
  }, [isTodayInView, currentTimePosition]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const scrollToNow = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || currentTimePosition === null) return;
    const targetTop = Math.max(0, currentTimePosition - container.clientHeight * 0.35);
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [currentTimePosition]);

  // ─── Snackbar helpers ─────────────────────────────────────────────────────────
  const dismissSnackbar = useCallback(() => {
    setSnackbar(prev => {
      if (prev.timerId) clearTimeout(prev.timerId);
      return { ...prev, visible: false, timerId: null };
    });
  }, []);

  const showSnackbar = useCallback((message: string, citaId: string, snapshot: SnackbarState['previousSnapshot']) => {
    setSnackbar(prev => {
      if (prev.timerId) clearTimeout(prev.timerId);
      const timerId = setTimeout(() => {
        setSnackbar(s => ({ ...s, visible: false, timerId: null }));
      }, 8000);
      return { visible: true, message, citaId, previousSnapshot: snapshot, timerId };
    });
  }, []);

  // ─── Autoscroll Helper ────────────────────────────────────────────────────────
  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  // Limpiar selección provisional al cambiar fecha o vista
  useEffect(() => {
    setProvisionalSlot(null);
  }, [selectedDateStr, vista]);

  /** Cancela cualquier drag de selección provisional o temporizador en curso */
  const cancelDrag = useCallback(() => {
    stopAutoScroll();
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressPendingRef.current = false;
    mousePendingRef.current = false;

    const pDrag = provisionalDragRef.current;
    if (pDrag.targetCol && pDrag.pointerId >= 0) {
      try {
        pDrag.targetCol.releasePointerCapture(pDrag.pointerId);
      } catch {}
    }

    provisionalDragRef.current = {
      active: false,
      mode: 'create',
      dayStr: '',
      empleadoId: '',
      originalDayStr: '',
      originalEmpleadoId: '',
      originalStartMin: 0,
      originalEndMin: 0,
      startMinutes: 0,
      grabOffsetY: 0,
      pointerId: -1,
      startX: 0,
      startY: 0,
      pointerType: '',
      targetCol: null,
      pending: false,
      wasDragged: false,
    };
    setHoveredSlot(null);
    if (
      interactionStateRef.current === 'selecting' ||
      interactionStateRef.current === 'moving-selection' ||
      interactionStateRef.current === 'scrolling'
    ) {
      interactionStateRef.current = 'idle';
    }
  }, [stopAutoScroll]);

  /** Cancela y elimina por completo el bloque provisional de forma atómica */
  const clearProvisionalSlot = useCallback(() => {
    stopAutoScroll();
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressPendingRef.current = false;
    mousePendingRef.current = false;

    const pDrag = provisionalDragRef.current;
    if (pDrag.targetCol && pDrag.pointerId >= 0) {
      try { pDrag.targetCol.releasePointerCapture(pDrag.pointerId); } catch {}
    }
    provisionalDragRef.current = {
      active: false,
      mode: 'create',
      dayStr: '',
      empleadoId: '',
      originalDayStr: '',
      originalEmpleadoId: '',
      originalStartMin: 0,
      originalEndMin: 0,
      startMinutes: 0,
      grabOffsetY: 0,
      pointerId: -1,
      startX: 0,
      startY: 0,
      pointerType: '',
      targetCol: null,
      pending: false,
      wasDragged: false,
    };
    setHoveredSlot(null);
    setProvisionalSlot(null);
    if (
      interactionStateRef.current === 'selecting' ||
      interactionStateRef.current === 'moving-selection' ||
      interactionStateRef.current === 'resizing-start' ||
      interactionStateRef.current === 'resizing-end'
    ) {
      interactionStateRef.current = 'idle';
    }
  }, [stopAutoScroll]);

  // ─── Efectos de Limpieza Automática de Selección Provisional ─────────────────

  // 1. Limpiar cuando el modal de citas se cierra (por Cancelar, X, Escape, click fuera o Guardado exitoso)
  useEffect(() => {
    if (isModalOpen === false) {
      clearProvisionalSlot();
    }
  }, [isModalOpen, clearProvisionalSlot]);

  // 2. Limpiar cuando cambia la fecha, vista, filtro de empleado, scope o empleado móvil
  useEffect(() => {
    clearProvisionalSlot();
  }, [selectedDateStr, vista, filtroEmpleado, scope, activeMobileEmpId, clearProvisionalSlot]);

  // 3. Limpiar al desmontarse el componente
  useEffect(() => {
    return () => {
      clearProvisionalSlot();
    };
  }, [clearProvisionalSlot]);

  /** Confirmación explícita: abre el formulario con la selección provisional configurada */
  const handleConfirmProvisional = useCallback(() => {
    if (!provisionalSlot) return;
    const { dayStr, empleadoId, startMin, endMin } = provisionalSlot;
    const durationMinutes = Math.max(15, endMin - startMin);
    onSlotClick({
      date: dayStr,
      time: minutesToTimeStr(startMin),
      empleadoId: empleadoId === 'all' ? defaultSlotEmpleadoId : empleadoId,
      durationMinutes,
    });
  }, [provisionalSlot, onSlotClick, defaultSlotEmpleadoId]);

  /** Cancela el movimiento de una cita existente */
  const cancelMove = useCallback(() => {
    stopAutoScroll();
    if (citaLongPressTimerRef.current) {
      clearTimeout(citaLongPressTimerRef.current);
      citaLongPressTimerRef.current = null;
    }
    citaMousePendingRef.current = false;

    const mv = moveRef.current;
    if (mv.targetEl && mv.pointerId >= 0) {
      try { mv.targetEl.releasePointerCapture(mv.pointerId); } catch {}
    }
    moveRef.current = {
      active: false, citaId: '', cita: null,
      originalDayStr: '', originalEmpleadoId: '', originalStartMin: 0,
      currentDayStr: '', currentEmpleadoId: '', currentStartMin: 0,
      pointerId: -1, startClientX: 0, startClientY: 0, pointerType: '',
      grabOffsetY: 0, targetEl: null, pending: false,
    };
    setMoveGhost(null);
    if (interactionStateRef.current === 'moving-appointment' || interactionStateRef.current === 'scrolling') {
      interactionStateRef.current = 'idle';
    }
  }, [stopAutoScroll]);

  /** Cancela el resize de una cita existente */
  const cancelResize = useCallback(() => {
    stopAutoScroll();
    const rs = resizeRef.current;
    if (rs.targetEl && rs.pointerId >= 0) {
      try { rs.targetEl.releasePointerCapture(rs.pointerId); } catch {}
    }
    resizeRef.current = {
      active: false, citaId: '', cita: null, handle: 'bottom',
      originalStartMin: 0, originalEndMin: 0,
      currentStartMin: 0, currentEndMin: 0,
      dayStr: '', empleadoId: '', pointerId: -1, targetEl: null,
    };
    setResizeGhost(null);
    if (interactionStateRef.current === 'resizing-start' || interactionStateRef.current === 'resizing-end') {
      interactionStateRef.current = 'idle';
    }
  }, [stopAutoScroll]);

  /** Limpia todas las interacciones activas */
  const cancelAllInteractions = useCallback(() => {
    cancelDrag();
    cancelMove();
    cancelResize();
    interactionStateRef.current = 'idle';
  }, [cancelDrag, cancelMove, cancelResize]);

  /** Cancelar gestos con Escape, Enter, perdida de foco o cambio de orientación */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelAllInteractions();
        clearProvisionalSlot();
        setSelectedCitaId(null);
      } else if (e.key === 'Enter' && provisionalSlot) {
        handleConfirmProvisional();
      }
    };

    const onWindowInterruption = () => {
      cancelAllInteractions();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onWindowInterruption);
    window.addEventListener('resize', onWindowInterruption);
    window.addEventListener('orientationchange', onWindowInterruption);
    window.addEventListener('pointercancel', onWindowInterruption);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onWindowInterruption);
      window.removeEventListener('resize', onWindowInterruption);
      window.removeEventListener('orientationchange', onWindowInterruption);
      window.removeEventListener('pointercancel', onWindowInterruption);
      cancelAllInteractions();
    };
  }, [cancelAllInteractions, clearProvisionalSlot, provisionalSlot, handleConfirmProvisional]);

  // ─── Gestor de Zoom Táctil (Pinch-to-Zoom) con Anclaje Focal ───────────────
  const pinchRef = useRef<{
    active: boolean;
    initialDist: number;
    initialHourHeight: number;
    midYInGrid: number;
    midYInContainer: number;
  }>({
    active: false,
    initialDist: 0,
    initialHourHeight: DEFAULT_HOUR_HEIGHT,
    midYInGrid: 0,
    midYInContainer: 0,
  });

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    let pinchMoveAttached = false;

    const onPinchTouchMove = (e: TouchEvent) => {
      if (e.touches.length < 2 || !pinchRef.current.active) return;
      if (e.cancelable) e.preventDefault();

      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const currentDist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      if (pinchRef.current.initialDist <= 0) return;

      const scale = currentDist / pinchRef.current.initialDist;
      const targetHeight = Math.min(
        MAX_HOUR_HEIGHT,
        Math.max(MIN_HOUR_HEIGHT, Math.round(pinchRef.current.initialHourHeight * scale))
      );

      if (targetHeight !== hourHeight) {
        requestAnimationFrame(() => {
          const ratio = targetHeight / pinchRef.current.initialHourHeight;
          const newMidYInGrid = pinchRef.current.midYInGrid * ratio;
          const newScrollTop = Math.max(0, newMidYInGrid - pinchRef.current.midYInContainer);

          updateHourHeight(targetHeight);
          if (container) {
            container.scrollTop = newScrollTop;
          }
        });
      }
    };

    const detachPinchMove = () => {
      if (!pinchMoveAttached) return;
      container.removeEventListener('touchmove', onPinchTouchMove);
      pinchMoveAttached = false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        // Al iniciar pellizco con 2 dedos, cancelar selecciones/movimientos incompletos
        cancelDrag();
        cancelMove();
        cancelResize();

        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const initialDist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
        const containerRect = container.getBoundingClientRect();
        const midYClient = (t1.clientY + t2.clientY) / 2;
        const midYInContainer = midYClient - containerRect.top;
        const midYInGrid = container.scrollTop + midYInContainer;

        pinchRef.current = {
          active: true,
          initialDist,
          initialHourHeight: hourHeight,
          midYInGrid,
          midYInContainer,
        };

        if (!pinchMoveAttached) {
          container.addEventListener('touchmove', onPinchTouchMove, { passive: false });
          pinchMoveAttached = true;
        }
      }
    };

    // Listener 100% pasivo para scroll de 1 dedo (nunca bloquea el hilo compositor en Android/iOS)
    const onPassiveTouchMove = (e: TouchEvent) => {
      if (moveRef.current.active || resizeRef.current.active || provisionalDragRef.current.active) {
        dateSwipeStartRef.current = null;
        return;
      }
      const origin = dateSwipeStartRef.current;
      if (origin && e.touches.length === 1) {
        const dx = e.touches[0].clientX - origin.x;
        const dy = e.touches[0].clientY - origin.y;
        if (Math.abs(dy) > TOUCH_MOVE_THRESHOLD && Math.abs(dy) >= Math.abs(dx)) {
          dateSwipeStartRef.current = null;
        } else if (Math.abs(dx) > TOUCH_MOVE_THRESHOLD && Math.abs(dx) > Math.abs(dy) * 1.35) {
          if (longPressPendingRef.current || provisionalDragRef.current.pending) cancelDrag();
          if (moveRef.current.pending) cancelMove();
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinchRef.current.active) {
        pinchRef.current.active = false;
        detachPinchMove();
      }
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onPassiveTouchMove, { passive: true });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      detachPinchMove();
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onPassiveTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [hourHeight, updateHourHeight, cancelDrag, cancelMove, cancelResize]);

  // Desseleccionar cita al hacer click fuera del calendario
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        !target.closest('.booking-card') &&
        !target.closest('.resize-handle') &&
        !target.closest('.provisional-card')
      ) {
        setSelectedCitaId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // ─── Autoscroll durante arrastre ──────────────────────────────────────────────
  const handleAutoScrollAndPosition = useCallback((clientY: number, onTick?: () => void) => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const containerRect = container.getBoundingClientRect();
    const EDGE_THRESHOLD = 45;

    let scrollSpeed = 0;
    if (clientY - containerRect.top < EDGE_THRESHOLD) {
      const diff = EDGE_THRESHOLD - (clientY - containerRect.top);
      scrollSpeed = -Math.max(4, Math.floor(diff / 2.5));
    } else if (containerRect.bottom - clientY < EDGE_THRESHOLD) {
      const diff = EDGE_THRESHOLD - (containerRect.bottom - clientY);
      scrollSpeed = Math.max(4, Math.floor(diff / 2.5));
    }

    if (scrollSpeed !== 0) {
      const stepScroll = () => {
        if (!scrollContainerRef.current) { stopAutoScroll(); return; }
        const isAnyDragActive =
          provisionalDragRef.current.active ||
          moveRef.current.active ||
          resizeRef.current.active;
        if (!isAnyDragActive) { stopAutoScroll(); return; }
        scrollContainerRef.current.scrollTop += scrollSpeed;
        onTick?.();
        autoScrollRafRef.current = requestAnimationFrame(stepScroll);
      };
      if (autoScrollRafRef.current === null) {
        autoScrollRafRef.current = requestAnimationFrame(stepScroll);
      }
    } else {
      stopAutoScroll();
      onTick?.();
    }
  }, [stopAutoScroll]);

  // ─── Handlers de Pointer Events (CREACIÓN y SELECCIÓN PROVISIONAL) ─────────────

  const handlePointerDown = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    dayStr: string,
    empleadoId: string,
  ) => {
    // Validar estado de la máquina de interacción
    if (!isStateIdleOr('selecting')) return;
    if ((e.target as HTMLElement).closest('.booking-card')) return;
    if ((e.target as HTMLElement).closest('.provisional-card')) return;

    if (moveRef.current.active || moveRef.current.pending || resizeRef.current.active) return;

    cancelDrag();
    interactionStateRef.current = 'selecting';

    const colEl = e.currentTarget;
    const rect = colEl.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const startMin = yToMinutes(y, 15, hourHeight);

    provisionalDragRef.current = {
      active: false,
      mode: 'create',
      dayStr,
      empleadoId,
      originalDayStr: dayStr,
      originalEmpleadoId: empleadoId,
      originalStartMin: startMin,
      originalEndMin: Math.min((HORA_FIN + 1) * 60, startMin + 60),
      startMinutes: startMin,
      grabOffsetY: 0,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pointerType: e.pointerType,
      targetCol: colEl,
      pending: true,
      wasDragged: false,
    };

    if (e.pointerType === 'mouse') {
      mousePendingRef.current = true;
      try { colEl.setPointerCapture(e.pointerId); } catch {}
    } else if (!isMobile) {
      // Tablet/Pen fuera de móvil compacto: long-press para selección de rango
      longPressPendingRef.current = true;
      longPressTimerRef.current = setTimeout(() => {
        if (!longPressPendingRef.current) return;
        longPressPendingRef.current = false;
        provisionalDragRef.current.active = true;

        if (typeof window !== 'undefined' && 'vibrate' in navigator) {
          try { navigator.vibrate([15, 30]); } catch {}
        }

        try { colEl.setPointerCapture(e.pointerId); } catch {}

        const endMin = Math.min((HORA_FIN + 1) * 60, startMin + 60);
        const isOverlap = checkOverlap(citasPorDia[dayStr] || [], empleadoId, startMin, endMin);
        setProvisionalSlot({
          dayStr,
          empleadoId,
          startMin,
          endMin,
          isOverlap,
        });
      }, TOUCH_LONG_PRESS_MS);
    } else {
      // En móvil: tap limpio sin long-press que bloquee el scroll vertical
      longPressPendingRef.current = true;
    }

    setHoveredSlot(null);
  }, [cancelDrag, citasPorDia, hourHeight, isMobile, isStateIdleOr]);

  const handlePointerMove = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    dayStr: string,
    empleadoId: string,
  ) => {
    const pDrag = provisionalDragRef.current;

    // ── Hover guide (SOLO mouse; en táctil jamás dispara getBoundingClientRect ni re-renders) ──
    if (
      !pDrag.active &&
      !longPressPendingRef.current &&
      !mousePendingRef.current &&
      !moveRef.current.active &&
      !resizeRef.current.active
    ) {
      if (e.pointerType !== 'mouse') return;
      if (
        (e.target as HTMLElement).closest('.booking-card') ||
        (e.target as HTMLElement).closest('.provisional-card')
      ) {
        setHoveredSlot(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const slotMin = yToMinutes(y, 15, hourHeight);
      const topPx = minutesToY(slotMin, hourHeight);
      setHoveredSlot({
        dayStr,
        empleadoId,
        top: topPx,
        timeLabel: formatTime12h(minutesToTimeStr(slotMin)),
      });
      return;
    }

    if (pDrag.mode !== 'create') return;
    if (pDrag.dayStr !== dayStr || pDrag.empleadoId !== empleadoId) return;

    const dist = Math.hypot(e.clientX - pDrag.startX, e.clientY - pDrag.startY);

    if (longPressPendingRef.current) {
      if (dist > TOUCH_MOVE_THRESHOLD) {
        interactionStateRef.current = 'scrolling';
        cancelDrag();
      }
      return;
    }

    if (mousePendingRef.current) {
      if (dist > MOUSE_MOVE_THRESHOLD) {
        mousePendingRef.current = false;
        provisionalDragRef.current.active = true;
        provisionalDragRef.current.wasDragged = true;
      } else {
        return;
      }
    }

    if (pDrag.active) {
      e.preventDefault();
      const colRect = e.currentTarget.getBoundingClientRect();
      const y = e.clientY - colRect.top;
      const currentMin = yToMinutes(Math.max(0, Math.min(y, colRect.height)), 15, hourHeight);

      const minStart = Math.min(pDrag.startMinutes, currentMin);
      let minEnd = Math.max(pDrag.startMinutes, currentMin);
      if (minEnd - minStart < 15) minEnd = minStart + 15;

      provisionalDragRef.current.wasDragged = true;

      const isOverlap = checkOverlap(citasPorDia[dayStr] || [], empleadoId, minStart, minEnd);
      setProvisionalSlot({
        dayStr,
        empleadoId,
        startMin: minStart,
        endMin: minEnd,
        isOverlap,
      });

      handleAutoScrollAndPosition(e.clientY);
    }
  }, [cancelDrag, citasPorDia, handleAutoScrollAndPosition]);

  const handlePointerUp = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    dayStr: string,
    empleadoId: string,
  ) => {
    const pDrag = provisionalDragRef.current;
    if (pDrag.mode !== 'create') return;

    const isPendingTouchTap = longPressPendingRef.current;
    const isPendingMouseClick = mousePendingRef.current;
    const wasActive = pDrag.active;
    const wasDragged = pDrag.wasDragged;
    const startMin = pDrag.startMinutes;

    cancelDrag();

    if (pDrag.dayStr !== dayStr || pDrag.empleadoId !== empleadoId) return;

    // Caso A: Clic simple o Tap rápido en espacio vacío -> abrir directo el formulario prellenado
    if (isPendingTouchTap || isPendingMouseClick || (!wasDragged && !wasActive)) {
      const targetEmpId = empleadoId === 'all' ? defaultSlotEmpleadoId : empleadoId;
      onSlotClick({
        date: dayStr,
        time: minutesToTimeStr(startMin),
        empleadoId: targetEmpId,
        durationMinutes: 30,
      });
      return;
    }

    // Caso B: Arrastre completado -> fijar el rango en el bloque provisional local (NO abre formulario)
    if (wasActive || wasDragged) {
      const rect = e.currentTarget.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const endMinRaw = yToMinutes(Math.max(0, Math.min(y, rect.height)), 15, hourHeight);

      const minStart = Math.min(startMin, endMinRaw);
      let minEnd = Math.max(startMin, endMinRaw);
      if (minEnd - minStart < 15) minEnd = minStart + 15;

      const isOverlap = checkOverlap(citasPorDia[dayStr] || [], empleadoId, minStart, minEnd);
      setProvisionalSlot({
        dayStr,
        empleadoId,
        startMin: minStart,
        endMin: minEnd,
        isOverlap,
      });
    }
  }, [cancelDrag, citasPorDia, defaultSlotEmpleadoId, onSlotClick, hourHeight]);

  const handlePointerCancel = useCallback(() => {
    cancelDrag();
  }, [cancelDrag]);

  // ─── Handlers de MOVIMIENTO de cita existente ─────────────────────────────────

  /** Encuentra qué columna (día + empleado) corresponde a un punto (clientX, clientY) */
  const findColumnAt = useCallback((clientX: number, clientY: number): { dayStr: string; empleadoId: string; colEl: HTMLElement } | null => {
    // Usamos elementsFromPoint para encontrar la columna bajo el cursor
    const elements = document.elementsFromPoint(clientX, clientY);
    for (const el of elements) {
      const col = (el as HTMLElement).closest('[data-drag-col]');
      if (col) {
        const colEl = col as HTMLElement;
        const dayStr = colEl.dataset.dayStr || '';
        const empleadoId = colEl.dataset.empleadoId || '';
        if (dayStr && empleadoId) {
          return { dayStr, empleadoId, colEl };
        }
      }
    }
    return null;
  }, []);

  // ─── Handlers de MOVIMIENTO y RESIZE del bloque PROVISIONAL (FASE 2) ─────────────

  const handleProvisionalBodyPointerDown = useCallback((
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if ((e.target as HTMLElement).closest('.resize-handle')) return;
    if (!provisionalSlot) return;
    if (!isStateIdleOr('moving-selection')) return;

    e.stopPropagation();
    interactionStateRef.current = 'moving-selection';

    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const grabOffsetY = e.clientY - rect.top;

    provisionalDragRef.current = {
      active: false,
      mode: 'move',
      dayStr: provisionalSlot.dayStr,
      empleadoId: provisionalSlot.empleadoId,
      originalDayStr: provisionalSlot.dayStr,
      originalEmpleadoId: provisionalSlot.empleadoId,
      originalStartMin: provisionalSlot.startMin,
      originalEndMin: provisionalSlot.endMin,
      startMinutes: provisionalSlot.startMin,
      grabOffsetY,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pointerType: e.pointerType,
      targetCol: card,
      pending: true,
      wasDragged: false,
    };

    try { card.setPointerCapture(e.pointerId); } catch {}
  }, [provisionalSlot]);

  const handleProvisionalBodyPointerMove = useCallback((
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const pDrag = provisionalDragRef.current;
    if (pDrag.mode !== 'move') return;

    const distX = Math.abs(e.clientX - pDrag.startX);
    const distY = Math.abs(e.clientY - pDrag.startY);
    const dist = Math.hypot(distX, distY);

    if (dist > 5) {
      pDrag.active = true;
      pDrag.wasDragged = true;
      pDrag.pending = false;
    }

    if (!pDrag.active) return;

    e.preventDefault();
    e.stopPropagation();

    let targetDayStr = pDrag.originalDayStr;
    let targetEmpleadoId = pDrag.originalEmpleadoId;
    let colEl: HTMLElement | null = null;

    // Solo evaluar cambio de columna/empleado si la distancia horizontal supera los 40px (acción explícita)
    if (distX > 40) {
      const colInfo = findColumnAt(e.clientX, e.clientY);
      if (colInfo) {
        if (colInfo.empleadoId !== pDrag.originalEmpleadoId) {
          if (canMoveToOtherEmployee()) {
            targetEmpleadoId = colInfo.empleadoId;
          }
        } else {
          targetEmpleadoId = colInfo.empleadoId;
        }
        targetDayStr = colInfo.dayStr || pDrag.originalDayStr;
        colEl = colInfo.colEl;
      }
    }

    let colRect: DOMRect | null = null;
    if (colEl) {
      colRect = colEl.getBoundingClientRect();
    } else if (pDrag.targetCol) {
      const parentCol = pDrag.targetCol.closest('[data-drag-col]') as HTMLElement | null;
      colRect = parentCol?.getBoundingClientRect() ?? null;
    }

    if (colRect) {
      const y = e.clientY - colRect.top - pDrag.grabOffsetY;
      const dur = pDrag.originalEndMin - pDrag.originalStartMin;
      // Ajuste estricto a incrementos de 15 minutos
      const newStartMin = yToMinutes(Math.max(0, y), 15, hourHeight);
      const clampedStart = Math.min(Math.max(HORA_INICIO * 60, newStartMin), (HORA_FIN + 1) * 60 - dur);
      const newEndMin = clampedStart + dur;

      const isOverlap = checkOverlap(citasPorDia[targetDayStr] || [], targetEmpleadoId, clampedStart, newEndMin);

      setProvisionalSlot({
        dayStr: targetDayStr,
        empleadoId: targetEmpleadoId,
        startMin: clampedStart,
        endMin: newEndMin,
        isOverlap,
      });
    }

    handleAutoScrollAndPosition(e.clientY);
  }, [findColumnAt, canMoveToOtherEmployee, citasPorDia, handleAutoScrollAndPosition, hourHeight]);

  const handleProvisionalBodyPointerUp = useCallback(() => {
    const pDrag = provisionalDragRef.current;
    if (pDrag.mode !== 'move') return;

    stopAutoScroll();
    if (pDrag.targetCol && pDrag.pointerId >= 0) {
      try { pDrag.targetCol.releasePointerCapture(pDrag.pointerId); } catch {}
    }

    const wasDragged = pDrag.wasDragged;
    pDrag.active = false;
    pDrag.pending = false;

    // Si fue un toque o clic único sin arrastrar -> abrir el formulario (CONFIRMACIÓN)
    if (!wasDragged) {
      handleConfirmProvisional();
    }
  }, [stopAutoScroll, handleConfirmProvisional]);

  const handleProvisionalResizePointerDown = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    handle: 'top' | 'bottom'
  ) => {
    e.stopPropagation();
    e.preventDefault();

    if (!provisionalSlot) return;
    const nextState = handle === 'top' ? 'resizing-start' : 'resizing-end';
    if (!isStateIdleOr(nextState)) return;

    interactionStateRef.current = nextState;

    const handleEl = e.currentTarget;
    provisionalDragRef.current = {
      active: true,
      mode: handle === 'top' ? 'resize-top' : 'resize-bottom',
      dayStr: provisionalSlot.dayStr,
      empleadoId: provisionalSlot.empleadoId,
      originalDayStr: provisionalSlot.dayStr,
      originalEmpleadoId: provisionalSlot.empleadoId,
      originalStartMin: provisionalSlot.startMin,
      originalEndMin: provisionalSlot.endMin,
      startMinutes: provisionalSlot.startMin,
      grabOffsetY: 0,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pointerType: e.pointerType,
      targetCol: handleEl,
      pending: false,
      wasDragged: false,
    };

    try { handleEl.setPointerCapture(e.pointerId); } catch {}
  }, [provisionalSlot]);

  const handleProvisionalResizePointerMove = useCallback((
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const pDrag = provisionalDragRef.current;
    if (pDrag.mode !== 'resize-top' && pDrag.mode !== 'resize-bottom') return;
    if (!provisionalSlot) return;

    e.preventDefault();
    e.stopPropagation();

    const colEl = pDrag.targetCol?.closest('[data-drag-col]') as HTMLElement | null;
    if (!colEl) return;

    const colRect = colEl.getBoundingClientRect();
    const y = e.clientY - colRect.top;
    const snapMin = yToMinutes(Math.max(0, y), 15, hourHeight);

    let newStartMin = provisionalSlot.startMin;
    let newEndMin = provisionalSlot.endMin;

    if (pDrag.mode === 'resize-top') {
      newStartMin = Math.min(snapMin, provisionalSlot.endMin - 15);
      newStartMin = Math.max(HORA_INICIO * 60, newStartMin);
    } else {
      newEndMin = Math.max(snapMin, provisionalSlot.startMin + 15);
      newEndMin = Math.min((HORA_FIN + 1) * 60, newEndMin);
    }

    pDrag.wasDragged = true;
    const isOverlap = checkOverlap(citasPorDia[provisionalSlot.dayStr] || [], provisionalSlot.empleadoId, newStartMin, newEndMin);

    setProvisionalSlot({
      ...provisionalSlot,
      startMin: newStartMin,
      endMin: newEndMin,
      isOverlap,
    });

    handleAutoScrollAndPosition(e.clientY);
  }, [provisionalSlot, citasPorDia, handleAutoScrollAndPosition]);

  const handleProvisionalResizePointerUp = useCallback(() => {
    const pDrag = provisionalDragRef.current;
    if (pDrag.mode !== 'resize-top' && pDrag.mode !== 'resize-bottom') return;

    stopAutoScroll();
    if (pDrag.targetCol && pDrag.pointerId >= 0) {
      try { pDrag.targetCol.releasePointerCapture(pDrag.pointerId); } catch {}
    }
    pDrag.active = false;
  }, [stopAutoScroll]);

  const handleMouseLeave = useCallback(() => {
    if (!provisionalDragRef.current.active && !longPressPendingRef.current && !mousePendingRef.current) {
      setHoveredSlot(null);
    }
  }, []);

  /** pointerdown en una booking-card — inicia posible movimiento */

  /** pointerdown en una booking-card — inicia posible movimiento */
  const handleCitaPointerDown = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
    citaDayStr: string,
    citaEmpleadoId: string,
  ) => {
    if ((e.target as HTMLElement).closest('.resize-handle')) return;
    if (!isStateIdleOr('moving-appointment')) return;

    e.stopPropagation();
    interactionStateRef.current = 'moving-appointment';

    // Guardar offset de agarre dentro de la cita
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const grabOffsetY = e.clientY - rect.top;

    const startMin = timeStrToMinutes(cita.hora);
    const isEditable = canMoveCita(cita);

    moveRef.current = {
      active: false,
      citaId: cita.id,
      cita,
      originalDayStr: citaDayStr,
      originalEmpleadoId: citaEmpleadoId,
      originalStartMin: startMin,
      currentDayStr: citaDayStr,
      currentEmpleadoId: citaEmpleadoId,
      currentStartMin: startMin,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      pointerType: e.pointerType,
      grabOffsetY,
      targetEl: card,
      pending: true,
    };

    if (isEditable) {
      if (e.pointerType === 'mouse') {
        citaMousePendingRef.current = true;
        try { card.setPointerCapture(e.pointerId); } catch {}
      } else {
        // Touch: long-press para activar movimiento
        citaLongPressTimerRef.current = setTimeout(() => {
          if (!moveRef.current.pending || moveRef.current.citaId !== cita.id) return;
          moveRef.current.active = true;
          moveRef.current.pending = false;

          if (typeof window !== 'undefined' && 'vibrate' in navigator) {
            try { navigator.vibrate([20, 40]); } catch {}
          }

          try { card.setPointerCapture(e.pointerId); } catch {}

          // Mostrar ghost inmediatamente
          const catColor = cita.servicio?.categoriaRel?.color || '#3b82f6';
          const duration = cita.duracion || 30;
          const topPx = minutesToY(startMin, hourHeight);
          const heightPx = Math.max(MIN_HEIGHT, duration * (hourHeight / 60));
          setMoveGhost({
            topPx, heightPx,
            dayStr: citaDayStr,
            empleadoId: citaEmpleadoId,
            startLabel: minutesToLabel(startMin),
            endLabel: minutesToLabel(startMin + duration),
            isOverlap: false,
            catColor,
          });
        }, CITA_MOVE_LONG_PRESS_MS);
      }
    }
  }, [canMoveCita]);

  /** pointermove en una booking-card */
  const handleCitaPointerMove = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
  ) => {
    const mv = moveRef.current;
    if (mv.citaId !== cita.id) return;
    if (!mv.pending && !mv.active) return;

    const distX = e.clientX - mv.startClientX;
    const distY = e.clientY - mv.startClientY;
    const dist = Math.hypot(distX, distY);

    // Touch pending: si el movimiento es muy grande antes del long-press, cancelar e ir a scrolling
    if (mv.pending && mv.pointerType !== 'mouse') {
      if (dist > TOUCH_MOVE_THRESHOLD) {
        interactionStateRef.current = 'scrolling';
        cancelMove();
      }
      return;
    }

    // Mouse pending: activar movimiento si supera el umbral
    if (citaMousePendingRef.current) {
      if (dist > CITA_MOVE_MOUSE_THRESHOLD) {
        citaMousePendingRef.current = false;
        moveRef.current.active = true;
        moveRef.current.pending = false;
      } else {
        return;
      }
    }

    if (!mv.active || !mv.cita) return;

    e.preventDefault();
    e.stopPropagation();

    // Determinar columna bajo el cursor (para cambio de profesional/día)
    const colInfo = findColumnAt(e.clientX, e.clientY);
    let targetDayStr = mv.currentDayStr;
    let targetEmpleadoId = mv.currentEmpleadoId;
    let colEl: HTMLElement | null = null;

    if (colInfo) {
      // En vista semanal unificada ('all'), conservar el profesional original al cambiar de día
      if (colInfo.empleadoId === 'all') {
        targetEmpleadoId = mv.originalEmpleadoId;
      } else if (colInfo.empleadoId !== mv.originalEmpleadoId) {
        if (canMoveToOtherEmployee()) {
          targetEmpleadoId = colInfo.empleadoId;
        }
      } else {
        targetEmpleadoId = colInfo.empleadoId;
      }
      targetDayStr = colInfo.dayStr || mv.originalDayStr;
      colEl = colInfo.colEl;
    }

    // Calcular nueva hora según la posición vertical
    let colRect: DOMRect | null = null;
    if (colEl) {
      colRect = colEl.getBoundingClientRect();
    } else if (mv.targetEl) {
      // fallback: usar la tarjeta original para estimar
      const parentCol = mv.targetEl.closest('[data-drag-col]') as HTMLElement | null;
      colRect = parentCol?.getBoundingClientRect() ?? null;
    }

    if (colRect) {
      const y = e.clientY - colRect.top - mv.grabOffsetY;
      const newStartMin = yToMinutes(Math.max(0, y), 5, hourHeight);
      const duration = mv.cita.duracion || 30;
      const clampedStart = Math.min(Math.max(HORA_INICIO * 60, newStartMin), (HORA_FIN + 1) * 60 - duration);

      moveRef.current.currentStartMin = clampedStart;
      moveRef.current.currentDayStr = targetDayStr;
      moveRef.current.currentEmpleadoId = targetEmpleadoId;

      const topPx = minutesToY(clampedStart, hourHeight);
      const heightPx = Math.max(MIN_HEIGHT, duration * (hourHeight / 60));
      const catColor = mv.cita.servicio?.categoriaRel?.color || '#3b82f6';

      const citasDiaTarget = citasPorDia[targetDayStr] || [];
      const isOverlap = checkOverlap(citasDiaTarget, targetEmpleadoId, clampedStart, clampedStart + duration);

      setMoveGhost({
        topPx, heightPx,
        dayStr: targetDayStr,
        empleadoId: targetEmpleadoId,
        startLabel: minutesToLabel(clampedStart),
        endLabel: minutesToLabel(clampedStart + duration),
        isOverlap,
        catColor,
      });
    }

    handleAutoScrollAndPosition(e.clientY);
  }, [cancelMove, canMoveToOtherEmployee, findColumnAt, citasPorDia, handleAutoScrollAndPosition]);

  /** pointerup en una booking-card — finaliza movimiento o dispara click */
  const handleCitaPointerUp = useCallback(async (
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
  ) => {
    const mv = moveRef.current;
    if (mv.citaId !== cita.id) return;

    const wasPending = mv.pending || citaMousePendingRef.current;
    const wasActive = mv.active;

    cancelMove();
    stopAutoScroll();

    // Click simple → abrir detalles
    if (wasPending) {
      setSelectedCitaId(prev => prev === cita.id ? null : cita.id);
      (onViewCita || onEditCita)(cita);
      return;
    }

    if (!wasActive) return;

    // Aplicar movimiento
    const newStartMin = mv.currentStartMin;
    const newDayStr = mv.currentDayStr;
    const newEmpleadoId = mv.currentEmpleadoId;

    // Si no hubo cambio real, no hacer nada
    if (
      newStartMin === mv.originalStartMin &&
      newDayStr === mv.originalDayStr &&
      newEmpleadoId === mv.originalEmpleadoId
    ) {
      return;
    }

    if (!onMoveCita) return;

    const newHora = minutesToTimeStr(newStartMin);
    const clientUpdatedAt = cita.updated_at || new Date().toISOString();

    const previousSnapshot = {
      fecha: getAppointmentDateString(cita.fecha),
      hora: cita.hora,
      duracion: cita.duracion,
      empleadoId: cita.empleado_id,
      clientUpdatedAt,
    };

    const result = await onMoveCita({
      citaId: cita.id,
      fecha: newDayStr,
      hora: newHora,
      empleadoId: newEmpleadoId,
      duracion: cita.duracion,
      clientUpdatedAt,
    });

    // Mostrar snackbar de deshacer solo si fue exitoso (result sin error)
    if (!result || !result.error) {
      const empNombre = empleados.find(emp => emp.id === newEmpleadoId)?.nombre?.split(' ')[0] || '';
      showSnackbar(
        `Cita movida a ${formatTime12h(newHora)}${empNombre ? ` · ${empNombre}` : ''}`,
        cita.id,
        previousSnapshot,
      );
    }
  }, [cancelMove, stopAutoScroll, onViewCita, onEditCita, onMoveCita, empleados, showSnackbar]);

  // ─── Handlers de RESIZE ───────────────────────────────────────────────────────

  const handleResizePointerDown = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
    handle: 'top' | 'bottom',
    citaDayStr: string,
    citaEmpleadoId: string,
  ) => {
    e.stopPropagation();
    e.preventDefault();

    if (!canMoveCita(cita)) return;
    const nextState = handle === 'top' ? 'resizing-start' : 'resizing-end';
    if (!isStateIdleOr(nextState)) return;

    interactionStateRef.current = nextState;

    const handleEl = e.currentTarget;
    const startMin = timeStrToMinutes(cita.hora);
    const endMin = startMin + (cita.duracion || 30);

    resizeRef.current = {
      active: true,
      citaId: cita.id,
      cita,
      handle,
      originalStartMin: startMin,
      originalEndMin: endMin,
      currentStartMin: startMin,
      currentEndMin: endMin,
      dayStr: citaDayStr,
      empleadoId: citaEmpleadoId,
      pointerId: e.pointerId,
      targetEl: handleEl,
    };

    try { handleEl.setPointerCapture(e.pointerId); } catch {}
  }, [canMoveCita]);

  const handleResizePointerMove = useCallback((
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
  ) => {
    const rs = resizeRef.current;
    if (!rs.active || rs.citaId !== cita.id) return;

    e.preventDefault();
    e.stopPropagation();

    // Encontrar columna para obtener coordenadas
    const colEl = (resizeRef.current.targetEl?.closest('[data-drag-col]')) as HTMLElement | null;
    if (!colEl) return;

    const colRect = colEl.getBoundingClientRect();
    const y = e.clientY - colRect.top;
    const snapMin = yToMinutes(Math.max(0, y), 15, hourHeight);

    let newStartMin = rs.currentStartMin;
    let newEndMin = rs.currentEndMin;

    if (rs.handle === 'top') {
      // Redimensionar desde arriba: cambiar hora inicio, mantener fin
      newStartMin = Math.min(snapMin, rs.currentEndMin - MIN_APPOINTMENT_MINUTES);
      newStartMin = Math.max(HORA_INICIO * 60, newStartMin);
    } else {
      // Redimensionar desde abajo: cambiar hora fin, mantener inicio
      newEndMin = Math.max(snapMin, rs.currentStartMin + MIN_APPOINTMENT_MINUTES);
      newEndMin = Math.min((HORA_FIN + 1) * 60, newEndMin);
    }

    resizeRef.current.currentStartMin = newStartMin;
    resizeRef.current.currentEndMin = newEndMin;

    const topPx = minutesToY(newStartMin, hourHeight);
    const heightPx = Math.max(MIN_HEIGHT, (newEndMin - newStartMin) * (hourHeight / 60));

    setResizeGhost({
      topPx, heightPx,
      dayStr: rs.dayStr,
      empleadoId: rs.empleadoId,
      startLabel: minutesToLabel(newStartMin),
      endLabel: minutesToLabel(newEndMin),
      durationMin: newEndMin - newStartMin,
    });

    handleAutoScrollAndPosition(e.clientY);
  }, [handleAutoScrollAndPosition]);

  const handleResizePointerUp = useCallback(async (
    e: React.PointerEvent<HTMLDivElement>,
    cita: CalendarAppointment,
  ) => {
    const rs = resizeRef.current;
    if (!rs.active || rs.citaId !== cita.id) return;

    const newStartMin = rs.currentStartMin;
    const newEndMin = rs.currentEndMin;

    cancelResize();
    stopAutoScroll();

    // Si no hubo cambio real, no hacer nada
    if (newStartMin === rs.originalStartMin && newEndMin === rs.originalEndMin) return;

    if (!onMoveCita) return;

    const newHora = minutesToTimeStr(newStartMin);
    const newDuracion = newEndMin - newStartMin;
    const clientUpdatedAt = cita.updated_at || new Date().toISOString();

    const previousSnapshot = {
      fecha: getAppointmentDateString(cita.fecha),
      hora: cita.hora,
      duracion: cita.duracion,
      empleadoId: cita.empleado_id,
      clientUpdatedAt,
    };

    const result = await onMoveCita({
      citaId: cita.id,
      fecha: rs.dayStr,
      hora: newHora,
      empleadoId: rs.empleadoId,
      duracion: newDuracion,
      clientUpdatedAt,
    });

    if (!result || !result.error) {
      showSnackbar(
        `Cita ajustada: ${formatTime12h(newHora)} · ${newDuracion} min`,
        cita.id,
        previousSnapshot,
      );
    }
  }, [cancelResize, stopAutoScroll, onMoveCita, showSnackbar]);

  // ─── Acción de Deshacer ───────────────────────────────────────────────────────
  const handleUndo = useCallback(async () => {
    const snap = snackbar.previousSnapshot;
    const citaId = snackbar.citaId;
    if (!citaId || !onMoveCita) return;

    dismissSnackbar();

    await onMoveCita({
      citaId,
      fecha: snap.fecha,
      hora: snap.hora,
      empleadoId: snap.empleadoId,
      duracion: snap.duracion,
      clientUpdatedAt: snap.clientUpdatedAt,
    });
  }, [snackbar, onMoveCita, dismissSnackbar]);

  // ─── Render ───────────────────────────────────────────────────────────────────

  const currentViewLabel = CALENDAR_VIEWS.find((v) => v.id === vista)?.label || 'Semana';
  const currentMonthLabel = fechaBase.toLocaleDateString('es', { month: 'long', year: 'numeric' });
  const todayDate = useMemo(() => parseCalendarDate(todayStr), [todayStr]);
  const todayDayNumber = todayDate.getDate();
  const mobileMonthTitle = useMemo(() => {
    const sameYear = fechaBase.getFullYear() === todayDate.getFullYear();
    return sameYear
      ? fechaBase.toLocaleDateString('es', { month: 'long' })
      : fechaBase.toLocaleDateString('es', { month: 'long', year: 'numeric' });
  }, [fechaBase, todayDate]);
  const isTodaySelected = selectedDateStr === todayStr;
  const isMonthMode = vista === 'mes' || vista === 'calendario';
  const isCompactMobileDay = isUnifiedMobileDay;

  const handleOpenMobileMenu = useCallback(() => {
    if (onOpenMobileMenu) {
      onOpenMobileMenu();
      return;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('novacita:open-mobile-menu'));
    }
  }, [onOpenMobileMenu]);

  const handleBackToMonth = useCallback(() => {
    updateCalendarView('mes');
  }, [updateCalendarView]);

  const handleShowDayFromMonth = useCallback(
    (date: string) => {
      setSelectedDateStr(date);
      updateCalendarView('dia');
    },
    [setSelectedDateStr, updateCalendarView],
  );

  const handleJumpToday = useCallback(() => {
    setSelectedDateStr(todayStr);
  }, [setSelectedDateStr, todayStr]);

  return (
    <div className="agenda-calendar relative flex min-h-0 flex-1 select-none flex-col overflow-hidden">
      <div className="agenda-calendar-controls">
        {/* Cabecera móvil única ultra-limpia (<= 48px) estilo Google/Apple Calendar */}
        <MobileAgendaHeader
          vista={vista}
          monthTitle={mobileMonthTitle}
          currentViewLabel={currentViewLabel}
          todayDayNumber={todayDayNumber}
          isTodaySelected={isTodaySelected}
          isBackgroundSyncing={isBackgroundSyncing}
          onOpenMenu={handleOpenMobileMenu}
          onBackToMonth={handleBackToMonth}
          onOpenViewSheet={() => setViewSheetOpen(true)}
          onJumpToday={handleJumpToday}
          onSelectView={updateCalendarView}
          onSwitchToList={onWorkspaceViewChange ? () => onWorkspaceViewChange('lista') : undefined}
        />

        {/* Escritorio: Fila 1 — Mes/Año, Hoy y flechas */}
        <div className="agenda-unified-bar hidden lg:flex">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setViewSheetOpen(true)}
              aria-label={`Cambiar vista: ${currentViewLabel}`}
              className="agenda-month-trigger"
            >
              <span className="truncate">{currentMonthLabel}</span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </button>
            {!isTodaySelected && (
              <button
                type="button"
                onClick={handleJumpToday}
                className="h-7 min-h-7 rounded-full border border-primary/35 bg-primary/10 px-2.5 text-[11px] font-bold text-foreground transition-colors hover:bg-primary/20"
              >
                Hoy
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Periodo anterior"
              onClick={() => cambiarFecha(-daysInCurrentView)}
              className="flex size-8 min-h-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Periodo siguiente"
              onClick={() => cambiarFecha(daysInCurrentView)}
              className="flex size-8 min-h-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>

        {/* Franja semanal: oculta en Vista Mes móvil (evita duplicar la grilla mensual) */}
        {!isMonthMode && (
          <WeekStrip
            selectedDate={selectedDateStr}
            todayStr={todayStr}
            onDaySelect={setSelectedDateStr}
            appointmentCountsByDate={appointmentCountsByDate}
          />
        )}

        {/* Escritorio: Fila de modo + alcance + vistas rápidas */}
        <div className="agenda-tabs-row hidden lg:flex">
          {mobileToolbar}
          <span className="agenda-tabs-divider" aria-hidden="true">|</span>
          <div className="agenda-workspace-tabs" role="group" aria-label="Vista del calendario">
            {(
              [
                { id: 'mes', label: 'Mes' },
                { id: 'semana', label: 'Sem' },
                { id: 'dia', label: 'Día' },
                { id: '3dias', label: '3D' },
              ] as const
            ).map((tab) => (
              <button
                type="button"
                key={tab.id}
                aria-pressed={vista === tab.id}
                onClick={() => updateCalendarView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Chips de equipo estilo Booksy: solo visibles cuando hay > 1 profesional (y en Vista Día/3D/Sem) */}
        {empleadosBase.length > 1 && (!isMobile || !isMonthMode) && (
          <div className="agenda-chips-row">
            <div className="agenda-employee-chips" role="group" aria-label="Filtrar profesionales">
              <button
                type="button"
                aria-pressed={activeMobileEmpId === 'all'}
                onClick={() => setActiveMobileEmpId('all')}
                className="!pl-2.5"
              >
                <span>Todos({empleadosBase.length})</span>
              </button>
              {empleadosBase.map((emp) => {
                const firstName = emp.nombre.split(' ')[0];
                const initial = firstName.charAt(0).toUpperCase() || '?';
                const count = appointmentCountsByEmployee[emp.id] || 0;
                const active = activeMobileEmpId === emp.id;
                return (
                  <button
                    type="button"
                    key={emp.id}
                    title={emp.nombre}
                    aria-pressed={active}
                    onClick={() => setActiveMobileEmpId(emp.id)}
                  >
                    <span
                      className={cn(
                        'flex size-5 items-center justify-center rounded-full text-[10px] font-black',
                        active
                          ? 'bg-black/15 text-foreground'
                          : 'bg-primary/15 text-primary',
                      )}
                    >
                      {initial}
                    </span>
                    <span>{firstName}</span>
                    {count > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 text-[10px] font-bold tabular-nums',
                          active ? 'bg-black/15' : 'bg-secondary text-muted-foreground',
                        )}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {isMonthMode && (
        <MonthCalendar
          selectedDate={selectedDateStr}
          todayStr={todayStr}
          overview={vista === 'calendario'}
          isMobile={isMobile}
          appointmentsByDay={indexedByDay}
          onSelect={setSelectedDateStr}
          onShowDay={handleShowDayFromMonth}
          onOpen={onViewCita || onEditCita}
        />
      )}

      <div className={cn('agenda-time-workspace', isMonthMode && 'hidden')}>
        <button type="button" className="agenda-edge agenda-edge-left" aria-label="Retroceder periodo" onClick={() => cambiarFecha(-daysInCurrentView)}>
          <ChevronLeft size={20} />
        </button>
        <button type="button" className="agenda-edge agenda-edge-right" aria-label="Avanzar periodo" onClick={() => cambiarFecha(daysInCurrentView)}>
          <ChevronRight size={20} />
        </button>

        {/* CONTENEDOR DE GRID Y HORAS (SCROLL) */}
        <div
          ref={scrollContainerRef}
          data-calendar-scroll
          onScroll={handleGridScroll}
          onTouchStart={handleDateSwipeStart}
          onTouchEnd={handleDateSwipeEnd}
          onTouchCancel={() => {
            dateSwipeStartRef.current = null;
          }}
          className="flex-1 min-h-0 overflow-auto relative custom-scrollbar bg-background overscroll-contain"
        >
        
        {/* Envoltorio con Ancho Mínimo */}
        <div
          ref={gridAnimationRef}
          className="flex flex-col"
          style={{ minWidth: minGridWidth, paddingBottom: 88 }}
        >
          {/* CABECERA DE DÍAS Y EMPLEADOS (oculta en móvil Vista Día con 1 columna para ahorrar 64px) */}
          {!isCompactMobileDay && (
          <div className="flex sticky top-0 bg-card border-b border-border/40 z-30 shadow-xs">
            {/* Esquina superior izquierda */}
            <div className="w-14 sm:w-20 shrink-0 sticky left-0 bg-card border-r border-border/40 z-40 flex items-center justify-center text-[10px] font-bold text-muted-foreground uppercase tracking-wider" />
            
            {/* Columnas de nombres de días y empleados */}
            <div className="flex-1 flex">
              {diasAMostrar.map((dia, dIdx) => {
                const esHoy = formatCalendarDate(dia) === todayStr;
                return (
                  <div
                    key={dIdx}
                    className={cn(
                      "flex-1 flex flex-col border-r border-border/20 last:border-r-0",
                      esHoy && "bg-primary/[0.035] text-primary"
                    )}
                  >
                    {/* Header del Día */}
                    <div className="py-1.5 sm:py-2 text-center border-b border-border/50 bg-card flex flex-col items-center justify-center min-w-[96px]">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        {DIAS_SEMANA_ABR[dia.getDay()]}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold transition-colors",
                          esHoy && "bg-primary text-primary-foreground shadow-xs"
                        )}
                      >
                        {dia.getDate()}
                      </span>
                    </div>

                    {/* Sub-headers de Empleados (ocultos si hay solo 1 profesional o en modo semanal unificado) */}
                    {!isUnifiedWeekMode && empleadosColumnas.length > 1 && (
                      <div className="flex divide-x divide-border/40 bg-secondary/25">
                        {empleadosColumnas.map((emp) => {
                          const empFirst = emp.nombre.split(' ')[0];
                          const empInitial = empFirst.charAt(0).toUpperCase() || '?';
                          return (
                            <div
                              key={emp.id}
                              className="flex flex-1 items-center justify-center gap-1.5 py-1.5 text-center text-xs sm:text-[11px] font-bold text-foreground truncate px-1"
                            >
                              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-black text-primary">
                                {empInitial}
                              </span>
                              <span className="truncate">{empFirst}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          )}

          {/* GRID DEL CALENDARIO */}
          <div className="flex relative shrink-0" style={{ height: `${TOTAL_HORAS * hourHeight}px` }}>
            
            {/* Columna lateral de Horas (limpia sin cajas ni bordes, estilo Google Calendar / Mockup 2) */}
            <div className="w-14 sm:w-20 shrink-0 sticky left-0 border-r border-border/35 bg-background z-20 select-none">
              {horasRegla.map((hora, idx) => (
                <div
                  key={idx}
                  className="relative pr-2.5 text-right text-[11px] font-medium text-muted-foreground tabular-nums"
                  style={{ height: `${hourHeight}px` }}
                >
                  <span className="absolute -top-2 right-2.5 leading-none">
                    {hora.label.replace(':00', '').replace(' p. m.', ' PM').replace(' a. m.', ' AM')}
                  </span>
                </div>
              ))}
            </div>

            {isTodayInView && currentTimePosition !== null && <div data-current-time-indicator className="agenda-now-line" style={{ top: currentTimePosition }} aria-label={`Hora actual ${businessNow}`}>
              <span className="agenda-now-label">{businessNow}</span><span className="agenda-now-dot" /><span className="agenda-now-rule" />
            </div>}

            {/* Grid principal */}
            <div className="flex-1 flex relative">
              
              {/* Líneas horizontales de hora y cuartos de hora con CSS puro (1 solo nodo GPU en vez de 95 divs) */}
              <div
                className="absolute inset-0 pointer-events-none select-none z-0"
                style={{
                  backgroundImage: `
                    repeating-linear-gradient(
                      to bottom,
                      transparent 0px,
                      transparent ${hourHeight - 1}px,
                      hsl(var(--border) / 0.35) ${hourHeight - 1}px,
                      hsl(var(--border) / 0.35) ${hourHeight}px
                    ),
                    repeating-linear-gradient(
                      to bottom,
                      transparent 0px,
                      transparent ${hourHeight / 2 - 1}px,
                      hsl(var(--border) / 0.14) ${hourHeight / 2 - 1}px,
                      hsl(var(--border) / 0.14) ${hourHeight / 2}px
                    )
                  `,
                }}
              />

              {/* Renderizado de Columnas por Día y Empleado */}
              {diasAMostrar.map((dia, dIdx) => {
                const diaStr = formatCalendarDate(dia);
                const citasDiaTodos = citasPorDia[diaStr] || [];
                const esHoy = diaStr === todayStr;

                const columnsForDay: Array<{ id: string; nombre: string }> =
                  isUnifiedWeekMode || isUnifiedMobileDay
                    ? [{ id: 'all', nombre: 'Todos' }]
                    : empleadosColumnas;

                return (
                  <div
                    key={dIdx}
                    className={cn(
                      "flex-1 flex divide-x divide-border/40 border-r border-border/50 last:border-r-0 h-full relative z-10",
                      esHoy && "bg-primary/[0.025]"
                    )}
                  >
                    {columnsForDay.map((emp) => {
                      const citasDiaRaw =
                        emp.id === 'all'
                          ? citasDiaTodos.filter((cita) =>
                              empleadosColumnas.some((e) => e.id === cita.empleado_id),
                            )
                          : citasDiaTodos.filter((cita) => cita.empleado_id === emp.id);
                      const citasDia = procesarCitasDia(citasDiaRaw);

                      const isProvisionalHere =
                        provisionalSlot?.dayStr === diaStr &&
                        (emp.id === 'all' || provisionalSlot?.empleadoId === emp.id);
                      const isHoverHere =
                        hoveredSlot?.dayStr === diaStr && hoveredSlot?.empleadoId === emp.id;
                      const isDraggingHere =
                        provisionalDragRef.current.active &&
                        provisionalDragRef.current.dayStr === diaStr &&
                        provisionalDragRef.current.empleadoId === emp.id;
                      const isMoveGhostHere =
                        moveGhost?.dayStr === diaStr &&
                        (emp.id === 'all' || moveGhost?.empleadoId === emp.id);
                      const isResizeGhostHere =
                        resizeGhost?.dayStr === diaStr &&
                        (emp.id === 'all' || resizeGhost?.empleadoId === emp.id);

                      return (
                        <div
                          key={emp.id}
                          data-drag-col={`${diaStr}-${emp.id}`}
                          data-day-str={diaStr}
                          data-empleado-id={emp.id}
                          className={cn(
                            "flex-1 relative h-full min-w-[96px] transition-colors duration-150",
                            isDraggingHere
                              ? "bg-primary/[0.05] cursor-ns-resize"
                              : "cursor-pointer hover:bg-primary/[0.03]",
                            isMoveGhostHere && "bg-primary/[0.04]",
                          )}
                          style={{
                            contain: 'layout style',
                            touchAction: (isDraggingHere || provisionalDragRef.current.active || moveRef.current.active || resizeRef.current.active)
                              ? 'none'
                              : isCompactMobileDay
                                ? 'pan-y'
                                : 'auto',
                          }}
                          onPointerDown={(e) => handlePointerDown(e, diaStr, emp.id)}
                          onPointerMove={(e) => handlePointerMove(e, diaStr, emp.id)}
                          onPointerUp={(e) => handlePointerUp(e, diaStr, emp.id)}
                          onPointerCancel={handlePointerCancel}
                          onMouseLeave={handleMouseLeave}
                        >
                          {/* ── ÚNICO Bloque PROVISIONAL de creación / ajuste ── */}
                          {isProvisionalHere && provisionalSlot && (
                            <div
                              data-provisional-card
                              tabIndex={0}
                              className={cn(
                                "provisional-card absolute left-1 right-1 z-30 overflow-visible rounded-xl border-2 border-dashed shadow-xl transition-all duration-75 select-none focus:outline-none focus:ring-2 focus:ring-primary cursor-grab active:cursor-grabbing",
                                provisionalSlot.isOverlap
                                  ? "border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300 shadow-amber-500/10"
                                  : "border-primary/80 bg-primary/20 backdrop-blur-[2px] shadow-primary/20 text-primary"
                              )}
                              style={{
                                top: `${minutesToY(provisionalSlot.startMin, hourHeight)}px`,
                                height: `${Math.max(15, minutesToY(provisionalSlot.endMin, hourHeight) - minutesToY(provisionalSlot.startMin, hourHeight))}px`,
                                touchAction: 'none',
                              }}
                              onPointerDown={handleProvisionalBodyPointerDown}
                              onPointerMove={handleProvisionalBodyPointerMove}
                              onPointerUp={handleProvisionalBodyPointerUp}
                            >
                              {/* Handle de resize SUPERIOR (Modificar Hora Inicio) */}
                              <div
                                className="resize-handle absolute left-0 right-0 -top-3 h-6 flex items-center justify-center cursor-n-resize z-40 group/rh select-none touch-none"
                                title="Arrastrar para ajustar la hora de inicio"
                                onPointerDown={(e) => handleProvisionalResizePointerDown(e, 'top')}
                                onPointerMove={handleProvisionalResizePointerMove}
                                onPointerUp={handleProvisionalResizePointerUp}
                              >
                                <div className="w-10 h-1.5 rounded-full bg-primary shadow-xs group-hover/rh:scale-110 transition-transform pointer-events-none" />
                              </div>

                              {/* Borde lateral indicador */}
                              <div className={cn(
                                "absolute left-0 top-0 bottom-0 w-1.5 rounded-l-xl",
                                provisionalSlot.isOverlap ? "bg-amber-500" : "bg-primary"
                              )} />

                              {/* Contenido del bloque provisional (solo info) */}
                              <div className="relative z-10 flex flex-col h-full p-1 pl-2.5 pointer-events-none overflow-hidden">
                                <div className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0 opacity-80" />
                                  <span className="text-[11px] font-black leading-tight truncate">
                                    {minutesToLabel(provisionalSlot.startMin)} – {minutesToLabel(provisionalSlot.endMin)}
                                  </span>
                                </div>
                                <span className="text-[10px] font-bold opacity-75 mt-0.5">
                                  {provisionalSlot.endMin - provisionalSlot.startMin} min
                                </span>
                                {provisionalSlot.isOverlap && (
                                  <div className="flex items-center gap-1 mt-0.5 px-1 py-0.5 rounded bg-amber-500/30 text-amber-900 dark:text-amber-200 font-extrabold text-[9px] border border-amber-500/40 w-fit">
                                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> Solapamiento
                                  </div>
                                )}
                              </div>

                              {/* Handle de resize INFERIOR (Modificar Hora Fin) */}
                              <div
                                className="resize-handle absolute left-0 right-0 -bottom-4.5 h-11 flex items-center justify-center cursor-s-resize z-40 group/rb select-none touch-none"
                                title="Arrastrar para ajustar la hora de fin"
                                onPointerDown={(e) => handleProvisionalResizePointerDown(e, 'bottom')}
                                onPointerMove={handleProvisionalResizePointerMove}
                                onPointerUp={handleProvisionalResizePointerUp}
                              >
                                <div className="w-12 h-2 rounded-full bg-primary shadow-xs group-hover/rb:scale-110 transition-transform pointer-events-none" />
                              </div>
                            </div>
                          )}

                          {/* ── Ghost Block de MOVIMIENTO de cita existente ── */}
                          {isMoveGhostHere && moveGhost && (
                            <div
                              className="absolute left-1 right-1 z-20 pointer-events-none overflow-hidden animate-in fade-in duration-75"
                              style={{
                                top: `${moveGhost.topPx}px`,
                                height: `${moveGhost.heightPx}px`,
                              }}
                            >
                              <div
                                className={cn(
                                  "absolute inset-0 rounded-xl border-2 border-dashed backdrop-blur-[3px] shadow-xl transition-colors",
                                  moveGhost.isOverlap
                                    ? "border-amber-500/80 bg-amber-500/15"
                                    : "border-primary/60 bg-primary/10"
                                )}
                                style={{ borderColor: moveGhost.isOverlap ? undefined : moveGhost.catColor + '99' }}
                              />
                              <div className="absolute left-0 top-0 bottom-0 w-1.5 rounded-l-xl" style={{ backgroundColor: moveGhost.catColor }} />
                              <div className="relative z-10 flex flex-col items-center justify-center h-full px-2 gap-0.5 text-center">
                                <div className="flex items-center gap-1">
                                  <GripVertical className="w-3 h-3 text-foreground/50" />
                                  <span className="text-[10px] font-black text-foreground/80">
                                    {moveGhost.startLabel} – {moveGhost.endLabel}
                                  </span>
                                </div>
                                {moveGhost.isOverlap && (
                                  <div className="flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[8px] font-bold">
                                    <AlertTriangle className="w-2 h-2" /> Solapamiento
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* ── Ghost Block de RESIZE de cita existente ── */}
                          {isResizeGhostHere && resizeGhost && (
                            <div
                              className="absolute left-1 right-1 z-20 pointer-events-none overflow-hidden"
                              style={{
                                top: `${resizeGhost.topPx}px`,
                                height: `${resizeGhost.heightPx}px`,
                              }}
                            >
                              <div className="absolute inset-0 rounded-xl border-2 border-dashed border-primary/70 bg-primary/10 backdrop-blur-[2px] shadow-lg" />
                              <div className="absolute left-0 top-0 bottom-0 w-1 rounded-l-xl bg-primary/80" />
                              <div className="relative z-10 flex flex-col items-center justify-center h-full px-2 gap-0.5 text-center">
                                <span className="text-[10px] font-black text-primary">
                                  {resizeGhost.startLabel} – {resizeGhost.endLabel}
                                </span>
                                {resizeGhost.heightPx >= 28 && (
                                  <span className="text-[9px] font-bold text-primary/80">
                                    {resizeGhost.durationMin} min
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* ── Hover Guide (cuando no hay drag) ── */}
                          {isHoverHere && !provisionalSlot && !moveGhost && hoveredSlot && (

                            <div
                              className="absolute left-1 right-1 rounded-lg border border-primary/30 bg-primary/5 pointer-events-none z-[1] flex items-center justify-center transition-all duration-75 animate-in fade-in zoom-in-95"
                              style={{
                                top: `${hoveredSlot.top}px`,
                                height: `${hourHeight / 2}px`,
                              }}
                            >
                              <span className="text-[10px] font-bold text-primary opacity-80 flex items-center gap-1">
                                <Plus className="w-3.5 h-3.5" /> Agendar {hoveredSlot.timeLabel}
                              </span>
                            </div>
                          )}

                          {/* ── Citas de este día para este estilista ── */}
                          {citasDia.map((cita) => {
                            const { topPx, heightPx, colIndex, totalColumns } = cita;
                            const catColor = cita.servicio?.categoriaRel?.color || '#ca9b2a';
                            const statusVisual: Record<string, { accent: string; pillCls: string; label: string }> = {
                              PENDIENTE: {
                                accent: '#ca9b2a',
                                label: 'Pendiente',
                                pillCls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                              },
                              CONFIRMADA: {
                                accent: '#24865a',
                                label: 'Confirmada',
                                pillCls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                              },
                              EN_PROGRESO: {
                                accent: '#3976B9',
                                label: 'En curso',
                                pillCls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
                              },
                              COMPLETADA: {
                                accent: '#3f765f',
                                label: 'Cumplida',
                                pillCls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                              },
                              CANCELADA: {
                                accent: '#756e67',
                                label: 'Cancelada',
                                pillCls: 'bg-muted text-muted-foreground',
                              },
                              NO_SHOW: {
                                accent: '#A40022',
                                label: 'No asistió',
                                pillCls: 'bg-red-500/15 text-red-700 dark:text-red-300',
                              },
                              REPROGRAMADA: {
                                accent: '#b45309',
                                label: 'Reprogramada',
                                pillCls: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
                              },
                            };
                            const appointmentVisual = statusVisual[cita.estado] ?? {
                              accent: catColor,
                              label: cita.estado,
                              pillCls: 'bg-secondary text-foreground',
                            };
                            
                            const widthPct = 100 / totalColumns;
                            const leftPct = colIndex * widthPct;
                            const gapPx = isUnifiedMobileDay ? 6 : 2;
                            const effectiveHeightPx = isUnifiedMobileDay
                              ? Math.max(heightPx, 58)
                              : heightPx;

                            // ── Umbrales de densidad de contenido ──
                            const isTiny   = !isUnifiedMobileDay && effectiveHeightPx < 38;
                            const isSmall  = !isUnifiedMobileDay && effectiveHeightPx >= 38 && effectiveHeightPx < 62;
                            const isMedium = !isUnifiedMobileDay && effectiveHeightPx >= 62 && effectiveHeightPx < 92;
                            const isLarge  = !isUnifiedMobileDay && effectiveHeightPx >= 92;

                            const isSelected     = selectedCitaId === cita.id;
                            const isBeingMoved   = moveRef.current.active && moveRef.current.citaId === cita.id;
                            const isBeingResized = resizeRef.current.active && resizeRef.current.citaId === cita.id;
                            const editable       = canMoveCita(cita);

                            // ── Nombre del cliente abreviado (p. ej. "María G.") ──
                            const fullName = cita.cliente_nombre ?? '';
                            const nameParts = fullName.trim().split(' ');
                            const shortName = nameParts.length > 1
                              ? `${nameParts[0]} ${nameParts[1][0]}.`
                              : nameParts[0] ?? '';

                            // Hora de inicio y fin
                            const startLabel = formatTime12h(cita.hora);
                            const endMin = (cita._startMin ?? 0) + (cita.duracion ?? 0);
                            const endLabel = minutesToLabel(endMin);

                            let tooltipText = `${cita.cliente_nombre}\nHora: ${startLabel} (${cita.duracion} min)\nServicio: ${cita.servicio?.nombre || 'N/A'}\nEstilista: ${cita.empleado?.nombre || 'N/A'}`;
                            if (cita.allowOverlap) tooltipText += `\n[Traslape: ${cita.overlapReason || 'Sin motivo'}]`;
                            if (editable) tooltipText += '\n↕ Mantén presionado para mover';

                            return (
                              <div
                                key={cita.id}
                                title={tooltipText}
                                className={cn(
                                  "booking-card group absolute flex select-none flex-col overflow-hidden rounded-xl border bg-card text-left transition-[box-shadow,opacity] duration-150",
                                  isUnifiedMobileDay
                                    ? "shadow-[0_2px_10px_rgba(15,23,42,0.06)] dark:shadow-none"
                                    : "shadow-xs",
                                  isBeingMoved || isBeingResized
                                    ? "opacity-35 shadow-none"
                                    : "hover:z-30 hover:shadow-md",
                                  isSelected && editable && "z-20 ring-2 ring-primary ring-offset-1 ring-offset-card shadow-md",
                                  editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                                )}
                                style={{
                                  top:    `${topPx}px`,
                                  height: `${effectiveHeightPx}px`,
                                  left:   `calc(${leftPct}% + ${gapPx}px)`,
                                  width:  `calc(${widthPct}% - ${gapPx * 2}px)`,
                                  borderColor: cita.allowOverlap
                                    ? '#d97706'
                                    : isUnifiedMobileDay
                                      ? 'hsl(var(--border) / 0.85)'
                                      : `color-mix(in srgb, ${appointmentVisual.accent} 34%, var(--color-border))`,
                                  backgroundColor: isUnifiedMobileDay
                                    ? undefined
                                    : cita.allowOverlap
                                      ? `color-mix(in srgb, ${appointmentVisual.accent} 12%, color-mix(in srgb, #f59e0b 9%, var(--color-card)))`
                                      : `color-mix(in srgb, ${appointmentVisual.accent} 10%, var(--color-card))`,
                                  borderStyle:  cita.allowOverlap ? 'dashed' : 'solid',
                                  borderWidth:  cita.allowOverlap ? '2px' : '1px',
                                  zIndex: isSelected ? 20 : 5,
                                  touchAction: (isBeingMoved || isBeingResized) ? 'none' : isUnifiedMobileDay ? 'pan-y' : 'pan-x pan-y',
                                }}
                                onPointerDown={(e) => handleCitaPointerDown(e, cita, diaStr, cita.empleado_id)}
                                onPointerMove={(e) => handleCitaPointerMove(e, cita)}
                                onPointerUp={(e) => handleCitaPointerUp(e, cita)}
                                onPointerCancel={() => { cancelMove(); cancelResize(); }}
                              >
                                {/* Handle de resize SUPERIOR — solo visible cuando seleccionada */}
                                {isSelected && editable && (
                                  <div
                                    className="resize-handle absolute left-0 right-0 -top-3 flex items-center justify-center cursor-n-resize z-30 h-8 group/rh"
                                    onPointerDown={(e) => handleResizePointerDown(e, cita, 'top', diaStr, cita.empleado_id)}
                                    onPointerMove={(e) => handleResizePointerMove(e, cita)}
                                    onPointerUp={(e) => handleResizePointerUp(e, cita)}
                                    onPointerCancel={() => cancelResize()}
                                    title="Arrastrar para cambiar la hora de inicio"
                                  >
                                    <div
                                      className="w-12 h-2 rounded-full shadow-sm transition-transform group-hover/rh:scale-110"
                                      style={{ backgroundColor: catColor }}
                                    />
                                  </div>
                                )}

                                {/* Barra lateral de estado (4px limpia como Mockup 2) */}
                                <div
                                  className="absolute bottom-0 left-0 top-0 w-1 shrink-0"
                                  style={{ backgroundColor: appointmentVisual.accent }}
                                />

                                {/* ─────────── TARJETA MÓVIL VISTA DÍA (Fidelidad 1:1 Mockup 2) ─────────── */}
                                {isUnifiedMobileDay ? (
                                  <div className="flex h-full flex-col justify-center overflow-hidden py-1.5 pl-3.5 pr-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-[10.5px] font-semibold text-muted-foreground tabular-nums leading-tight">
                                          {startLabel} · {cita.duracion} min
                                          {activeMobileEmpId === 'all' && empleadosBase.length > 1 && cita.empleado?.nombre && (
                                            <span className="ml-1.5 font-semibold text-foreground/65">
                                              · {cita.empleado.nombre.split(' ')[0]}
                                            </span>
                                          )}
                                        </p>
                                        <div className="mt-0.5 flex items-center gap-1 overflow-hidden">
                                          {cita.allowOverlap && (
                                            <span className="shrink-0 text-[10px] text-amber-500">⚠</span>
                                          )}
                                          <p className="truncate text-[13px] font-bold leading-snug text-foreground">
                                            {cita.cliente_nombre}
                                          </p>
                                        </div>
                                        {cita.servicio?.nombre && (
                                          <p className="truncate text-[11px] font-medium leading-tight text-muted-foreground">
                                            {cita.servicio.nombre}
                                          </p>
                                        )}
                                      </div>

                                      <span
                                        className={cn(
                                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                          appointmentVisual.pillCls,
                                        )}
                                      >
                                        {appointmentVisual.label}
                                      </span>
                                    </div>
                                  </div>
                                ) : (
                                <div className="pl-2.5 pr-1.5 pt-1 pb-1 flex flex-col h-full justify-start overflow-hidden">

                                  {/* TINY (<38px): solo nombre abreviado + hora en una línea */}
                                  {isTiny && (
                                    <div className="flex items-center gap-1 h-full overflow-hidden">
                                      <p className="text-[10px] font-bold text-foreground leading-none truncate">
                                        {shortName}
                                      </p>
                                      <span className="text-[9px] font-semibold text-muted-foreground shrink-0 leading-none tabular-nums">
                                        {startLabel}
                                      </span>
                                    </div>
                                  )}

                                  {/* SMALL (38–62px): nombre + hora de inicio */}
                                  {isSmall && (
                                    <>
                                      <div className="flex items-center gap-1 overflow-hidden">
                                        {cita.allowOverlap && (
                                          <span className="text-amber-500 shrink-0 text-[10px]">⚠</span>
                                        )}
                                        <p className="text-[11px] font-bold text-foreground leading-tight truncate">
                                          {shortName}
                                        </p>
                                      </div>
                                      <p className="text-[10px] font-semibold text-muted-foreground leading-none mt-0.5 truncate tabular-nums">
                                        {startLabel}
                                      </p>
                                    </>
                                  )}

                                  {/* MEDIUM (62–92px): nombre, rango horario, servicio */}
                                  {isMedium && (
                                    <>
                                      <div className="flex items-center gap-1 overflow-hidden">
                                        {cita.allowOverlap && (
                                          <span className="text-amber-500 shrink-0 text-[10px]">⚠</span>
                                        )}
                                        <p className="text-xs font-bold text-foreground leading-tight truncate">
                                          {cita.cliente_nombre}
                                        </p>
                                        {isUnifiedWeekMode && cita.empleado?.nombre && (
                                          <span className="ml-auto shrink-0 rounded bg-foreground/8 px-1 py-0.5 text-[9px] font-bold text-foreground/75">
                                            {cita.empleado.nombre.split(' ')[0].slice(0, 3).toUpperCase()}
                                          </span>
                                        )}
                                        {editable && !isUnifiedWeekMode && (
                                          <GripVertical className="hidden sm:block w-3 h-3 shrink-0 text-foreground/25 ml-auto" />
                                        )}
                                      </div>
                                      <p className="text-[10px] font-semibold text-muted-foreground leading-none mt-0.5 truncate tabular-nums">
                                        {startLabel} · {cita.duracion} min
                                      </p>
                                      {cita.servicio?.nombre && (
                                        <span className="flex items-center gap-1 mt-1 text-[10px] font-medium text-foreground/75 truncate">
                                          <Scissors className="w-2.5 h-2.5 shrink-0" style={{ color: catColor }} />
                                          {cita.servicio.nombre}
                                        </span>
                                      )}
                                    </>
                                  )}

                                  {/* LARGE (≥92px): todo el detalle */}
                                  {isLarge && (
                                    <>
                                      {/* Fila superior: nombre + grip */}
                                      <div className="flex items-start gap-1 overflow-hidden">
                                        <div className="flex items-center gap-1 flex-1 overflow-hidden min-w-0">
                                          {cita.allowOverlap && (
                                            <span
                                              className="inline-flex items-center justify-center w-4 h-4 rounded bg-amber-500/20 border border-amber-500/30 text-amber-600 dark:text-amber-400 font-extrabold text-[9px] shrink-0"
                                              title={`Traslape: ${cita.overlapReason || 'Sin motivo'}`}
                                            >⚠</span>
                                          )}
                                          <p className="text-xs font-bold text-foreground leading-tight truncate">
                                            {cita.cliente_nombre}
                                          </p>
                                        </div>
                                        {editable && (
                                          <GripVertical className="hidden sm:block w-3.5 h-3.5 shrink-0 text-foreground/20 mt-0.5" />
                                        )}
                                      </div>

                                      {/* Rango horario */}
                                      <div className="flex items-center gap-1 mt-0.5">
                                        <Clock className="w-2.5 h-2.5 shrink-0 text-muted-foreground" />
                                        <span className="text-[10px] font-semibold text-muted-foreground truncate tabular-nums">
                                          {startLabel} – {endLabel}
                                        </span>
                                        <span className="text-[9px] text-muted-foreground/75 shrink-0">
                                          {cita.duracion} min
                                        </span>
                                      </div>

                                      {/* Servicio */}
                                      {cita.servicio?.nombre && (
                                        <span className="flex items-center gap-1 mt-1 text-[10px] font-medium text-foreground/80 truncate">
                                          <Scissors className="w-2.5 h-2.5 shrink-0" style={{ color: catColor }} />
                                          {cita.servicio.nombre}
                                        </span>
                                      )}

                                      {/* Colaborador (solo vista 'all') */}
                                      {scope === 'all' && cita.empleado?.nombre && (
                                        <span className="flex items-center gap-1 mt-0.5 text-[10px] font-medium text-muted-foreground truncate">
                                          <User className="w-2.5 h-2.5 shrink-0" style={{ color: catColor }} />
                                          {cita.empleado.nombre.split(' ')[0]}
                                        </span>
                                      )}

                                      {/* Badge de estado */}
                                      {effectiveHeightPx >= 110 && (
                                        <span className={cn(
                                          "inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold w-fit",
                                          appointmentVisual.pillCls
                                        )}>
                                          {appointmentVisual.label}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                                )}

                                {/* Handle de resize INFERIOR — solo visible cuando seleccionada */}
                                {isSelected && editable && (
                                  <div
                                    className="resize-handle absolute left-0 right-0 -bottom-4.5 flex items-center justify-center cursor-s-resize z-30 h-11 group/rb touch-none"
                                    onPointerDown={(e) => handleResizePointerDown(e, cita, 'bottom', diaStr, cita.empleado_id)}
                                    onPointerMove={(e) => handleResizePointerMove(e, cita)}
                                    onPointerUp={(e) => handleResizePointerUp(e, cita)}
                                    onPointerCancel={() => cancelResize()}
                                    title="Arrastrar para cambiar la hora de fin"
                                  >
                                    <div
                                      className="w-12 h-2 rounded-full shadow-sm transition-transform group-hover/rb:scale-110"
                                      style={{ backgroundColor: catColor }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>



        {/* OVERLAY DE CARGA: solo en la carga inicial vacía (sin backdrop-blur ni bloqueo en cambios de día) */}
        {isLoading && citas.length === 0 && (
          <div className="absolute inset-0 bg-background/60 z-50 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3 p-5 rounded-2xl bg-card border border-border shadow-lg">
              <div className="w-7 h-7 border-3 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-xs font-bold text-muted-foreground tracking-wide">Cargando agenda...</p>
            </div>
          </div>
        )}

      </div>

      </div>

      {/* Botón flotante limpio (+) + acceso rápido "Ahora" */}
      {!provisionalSlot && !isModalOpen && (
        <div className="agenda-fab-wrap">
          {showNowJump && (
            <button
              type="button"
              onClick={scrollToNow}
              className="agenda-now-jump"
              aria-label="Ir a la hora actual"
            >
              <Clock className="size-3.5 text-red-500" />
              <span>Ahora</span>
            </button>
          )}
          <Button
            type="button"
            className="agenda-fab-create"
            aria-label="Nueva cita"
            onClick={onCreateCita}
            disabled={createDisabled || !onCreateCita}
          >
            <Plus size={26} strokeWidth={2.5} />
          </Button>
        </div>
      )}

      {/* Hoja desplegable de Vista + Mini Calendario (abierta desde Mes Año ▾) */}
      <AgendaViewSheet
        open={viewSheetOpen}
        onOpenChange={setViewSheetOpen}
        view={vista}
        selectedDate={selectedDateStr}
        todayStr={todayStr}
        appointmentCountsByDate={appointmentCountsByDate}
        onViewChange={updateCalendarView}
        onDaySelect={setSelectedDateStr}
        onCreate={onCreateCita}
        disabled={createDisabled}
        onZoomIn={() => updateHourHeight(hourHeight + 15)}
        onZoomOut={() => updateHourHeight(hourHeight - 15)}
        canSeeAll={canSeeAll}
        scope={scope}
        onScopeChange={onScopeChange}
        onSwitchToList={onWorkspaceViewChange ? () => onWorkspaceViewChange('lista') : undefined}
      />
      {/* ── BARRA DE CONFIRMACIÓN PROVISIONAL ────────────────────────────────── */}
      {provisionalSlot && (
        <div
          className="sticky bottom-0 left-0 right-0 z-50 animate-in slide-in-from-bottom-2 fade-in duration-150"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className={cn(
            "flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 border-t shadow-2xl bg-card/95 backdrop-blur-[8px]",
            provisionalSlot.isOverlap ? "border-amber-500/40" : "border-primary/20"
          )}>
            <div className={cn(
              "w-1 h-10 rounded-full shrink-0",
              provisionalSlot.isOverlap ? "bg-amber-500" : "bg-primary"
            )} />
            <div className="flex flex-col flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Clock className={cn("w-3.5 h-3.5 shrink-0", provisionalSlot.isOverlap ? "text-amber-500" : "text-primary")} />
                <span className="text-sm font-black text-foreground leading-none truncate">
                  {minutesToLabel(provisionalSlot.startMin)} – {minutesToLabel(provisionalSlot.endMin)}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {provisionalSlot.endMin - provisionalSlot.startMin} min
                </span>
                {provisionalSlot.isOverlap && (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> Solapamiento
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); clearProvisionalSlot(); }}
              className="h-11 sm:h-9 px-3 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted/60 transition-colors shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cancelar</span>
            </button>
            <Button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleConfirmProvisional(); }}
              className="h-11 sm:h-9 px-4 text-xs font-black bg-primary text-primary-foreground hover:bg-primary/90 shadow-md rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Agendar
            </Button>
          </div>
        </div>
      )}

      {/* ── SNACKBAR DE DESHACER ─────────────────────────────────────────────── */}
      {snackbar.visible && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-50 animate-in slide-in-from-bottom-3 fade-in duration-200">
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-foreground text-background shadow-2xl border border-border/20 text-xs font-semibold max-w-[320px]">
            <span className="truncate">{snackbar.message}</span>
            <button
              onClick={handleUndo}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-primary-foreground font-bold text-[11px] hover:bg-primary/80 transition-colors shrink-0 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" /> Deshacer
            </button>
            <button
              onClick={dismissSnackbar}
              className="p-0.5 rounded hover:bg-background/20 transition-colors shrink-0 cursor-pointer"
              aria-label="Cerrar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
