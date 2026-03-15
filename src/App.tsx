import React, { useState, useEffect, useMemo } from 'react';
import { 
  Play, 
  Square, 
  Pause, 
  RotateCcw, 
  History, 
  BarChart3, 
  Clock, 
  Calendar, 
  Trash2, 
  Edit3, 
  Download,
  Plus,
  ChevronRight,
  ChevronLeft,
  Timer,
  LogOut,
  User
} from 'lucide-react';
import { 
  format, 
  differenceInSeconds, 
  parseISO, 
  startOfDay, 
  endOfDay, 
  isWithinInterval, 
  subDays, 
  eachDayOfInterval,
  isSameDay,
  startOfWeek,
  endOfWeek
} from 'date-fns';
import { ar } from 'date-fns/locale';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell
} from 'recharts';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { WorkSession, SessionStatus, PausePeriod } from './types';
import { supabase } from './lib/supabase';
import { Auth } from './components/Auth';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const App: React.FC = () => {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [currentSession, setCurrentSession] = useState<Partial<WorkSession> | null>(null);
  const [status, setStatus] = useState<SessionStatus>('idle');

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeTab, setActiveTab] = useState<'tracker' | 'history' | 'analytics'>('tracker');

  const [editingSession, setEditingSession] = useState<WorkSession | null>(null);
  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);
  const [isAddingManual, setIsAddingManual] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [analyticsRange, setAnalyticsRange] = useState<7 | 30 | 90 | 180>(7);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Auth listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Fetch data from Supabase
  useEffect(() => {
    if (!user) return;

    const fetchData = async () => {
      // Fetch completed sessions
      const { data: sessionsData, error: sessionsError } = await supabase
        .from('sessions')
        .select('*')
        .order('clock_in', { ascending: false });

      if (!sessionsError && sessionsData) {
        setSessions(sessionsData.map(s => ({
          id: s.id,
          date: s.date,
          clockIn: s.clock_in,
          clockOut: s.clock_out,
          pauses: s.pauses || [],
          totalHours: s.total_hours,
          notes: s.notes
        })));
      }

      // Fetch active session if any
      const { data: activeData, error: activeError } = await supabase
        .from('active_sessions')
        .select('*')
        .single();

      if (!activeError && activeData) {
        setCurrentSession({
          id: activeData.id,
          date: activeData.date,
          clockIn: activeData.clock_in,
          pauses: activeData.pauses || [],
          totalHours: 0,
          notes: activeData.notes
        });
        setStatus(activeData.status as SessionStatus);
        setNoteText(activeData.notes || '');
      } else {
        setCurrentSession(null);
        setStatus('idle');
      }
    };

    fetchData();
  }, [user]);

  // Update current time for header
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handleManualAdd = async () => {
    const now = new Date();
    const newSession: WorkSession = {
      id: crypto.randomUUID(),
      date: format(now, 'yyyy-MM-dd'),
      clockIn: now.toISOString(),
      clockOut: now.toISOString(),
      pauses: [],
      totalHours: 0,
      notes: ''
    };
    setEditingSession(newSession);
    setIsAddingManual(true);
  };

  const handleClockIn = async () => {
    if (!user) return;
    const now = new Date().toISOString();
    const sessionData = {
      id: crypto.randomUUID(),
      user_id: user.id,
      date: format(new Date(), 'yyyy-MM-dd'),
      clock_in: now,
      pauses: [],
      notes: '',
      status: 'active'
    };

    const { error } = await supabase.from('active_sessions').insert(sessionData);
    if (error) {
      console.error('Error clocking in:', error);
      return;
    }

    setCurrentSession({
      id: sessionData.id,
      date: sessionData.date,
      clockIn: sessionData.clock_in,
      pauses: [],
      totalHours: 0,
      notes: ''
    });
    setStatus('active');
    setElapsedSeconds(0);
    setNoteText('');
  };

  const handlePause = async () => {
    if (status !== 'active' || !currentSession) return;
    const now = new Date().toISOString();
    const updatedPauses = [...(currentSession.pauses || []), { start: now }];
    
    const { error } = await supabase
      .from('active_sessions')
      .update({ pauses: updatedPauses, status: 'paused' })
      .eq('id', currentSession.id);

    if (error) {
      console.error('Error pausing:', error);
      return;
    }

    setCurrentSession(prev => ({
      ...prev!,
      pauses: updatedPauses
    }));
    setStatus('paused');
  };

  const handleResume = async () => {
    if (status !== 'paused' || !currentSession) return;
    const now = new Date().toISOString();
    const lastPause = currentSession.pauses![currentSession.pauses!.length - 1];
    const updatedPauses = [
      ...currentSession.pauses!.slice(0, -1),
      { ...lastPause, end: now }
    ];

    const { error } = await supabase
      .from('active_sessions')
      .update({ pauses: updatedPauses, status: 'active' })
      .eq('id', currentSession.id);

    if (error) {
      console.error('Error resuming:', error);
      return;
    }

    setCurrentSession(prev => ({ ...prev!, pauses: updatedPauses }));
    setStatus('active');
  };

  const handleClockOut = async () => {
    if (status === 'idle' || !currentSession || !user) return;
    
    const now = new Date().toISOString();
    const finalSession: WorkSession = {
      ...(currentSession as WorkSession),
      clockOut: now,
      totalHours: elapsedSeconds / 3600,
      notes: noteText
    };

    if (status === 'paused') {
      const lastPause = finalSession.pauses[finalSession.pauses.length - 1];
      if (!lastPause.end) {
        lastPause.end = now;
      }
    }

    // Save to completed sessions
    const { error: saveError } = await supabase.from('sessions').insert({
      id: finalSession.id,
      user_id: user.id,
      date: finalSession.date,
      clock_in: finalSession.clockIn,
      clock_out: finalSession.clockOut,
      pauses: finalSession.pauses,
      total_hours: finalSession.totalHours,
      notes: finalSession.notes
    });

    if (saveError) {
      console.error('Error saving session:', saveError);
      return;
    }

    // Delete from active sessions
    await supabase.from('active_sessions').delete().eq('id', currentSession.id);

    setSessions(prev => [finalSession, ...prev]);
    setCurrentSession(null);
    setStatus('idle');
    setElapsedSeconds(0);
    setNoteText('');
  };

  const deleteSession = async (id: string) => {
    const { error } = await supabase.from('sessions').delete().eq('id', id);
    if (error) {
      console.error('Error deleting session:', error);
      return;
    }
    setSessions(prev => prev.filter(s => s.id !== id));
    setSessionToDelete(null);
  };

  const updateSession = async (updated: WorkSession) => {
    if (!user) return;

    if (isAddingManual) {
      const { error } = await supabase.from('sessions').insert({
        id: updated.id,
        user_id: user.id,
        date: updated.date,
        clock_in: updated.clockIn,
        clock_out: updated.clockOut,
        pauses: updated.pauses,
        total_hours: updated.totalHours,
        notes: updated.notes
      });
      if (error) {
        console.error('Error adding manual session:', error);
        return;
      }
      setSessions(prev => [updated, ...prev]);
      setIsAddingManual(false);
    } else {
      const { error } = await supabase.from('sessions').update({
        date: updated.date,
        clock_in: updated.clockIn,
        clock_out: updated.clockOut,
        pauses: updated.pauses,
        total_hours: updated.totalHours,
        notes: updated.notes
      }).eq('id', updated.id);
      
      if (error) {
        console.error('Error updating session:', error);
        return;
      }
      setSessions(prev => prev.map(s => s.id === updated.id ? updated : s));
    }
    setEditingSession(null);
  };

  const formatDuration = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Timer logic
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (status === 'active' && currentSession?.clockIn) {
      interval = setInterval(() => {
        const now = new Date();
        const start = parseISO(currentSession.clockIn!);
        let totalSeconds = differenceInSeconds(now, start);
        
        // Subtract pauses
        currentSession.pauses?.forEach(pause => {
          const pauseStart = parseISO(pause.start);
          const pauseEnd = pause.end ? parseISO(pause.end) : now;
          totalSeconds -= differenceInSeconds(pauseEnd, pauseStart);
        });

        setElapsedSeconds(totalSeconds);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [status, currentSession]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  // Sync notes to active session
  useEffect(() => {
    if (status !== 'idle' && currentSession?.id) {
      const timer = setTimeout(async () => {
        await supabase
          .from('active_sessions')
          .update({ notes: noteText })
          .eq('id', currentSession.id);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [noteText, status, currentSession?.id]);

  const todayTotalHours = useMemo(() => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const completedToday = sessions
      .filter(s => s.date === today)
      .reduce((acc, s) => acc + s.totalHours, 0);
    
    const currentActive = status !== 'idle' ? elapsedSeconds / 3600 : 0;
    return completedToday + currentActive;
  }, [sessions, elapsedSeconds, status]);

  const analyticsData = useMemo(() => {
    let days: Date[];
    
    if (analyticsRange === 7) {
      // Standard Arabic Week: Saturday to Friday
      const weekStart = startOfWeek(new Date(), { weekStartsOn: 6 }); // 6 = Saturday
      days = eachDayOfInterval({
        start: weekStart,
        end: endOfWeek(new Date(), { weekStartsOn: 6 })
      });
    } else {
      const intervalStart = subDays(new Date(), analyticsRange - 1);
      days = eachDayOfInterval({
        start: intervalStart,
        end: new Date()
      });
    }

    return days.map(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const daySessions = sessions.filter(s => s.date === dateStr);
      const total = daySessions.reduce((acc, s) => acc + s.totalHours, 0);
      
      // For longer ranges, use shorter labels
      let label = format(day, 'EEE', { locale: ar });
      if (analyticsRange > 7) {
        label = format(day, 'dd/MM');
      }

      return {
        date: label,
        fullDate: dateStr,
        hours: parseFloat(total.toFixed(2))
      };
    });
  }, [sessions, analyticsRange]);

  const stats = useMemo(() => {
    const hours = analyticsData.map(d => d.hours);
    const total = hours.reduce((acc, h) => acc + h, 0);
    const avg = total / hours.length;
    const max = Math.max(...hours);
    const min = Math.min(...hours.filter(h => h > 0));

    // Calculate "This Week" (Starting Saturday)
    const weekStart = startOfWeek(new Date(), { weekStartsOn: 6 }); // 6 = Saturday
    const weekEnd = endOfWeek(new Date(), { weekStartsOn: 6 });
    const thisWeekSessions = sessions.filter(s => {
      const d = parseISO(s.date);
      return d >= weekStart && d <= weekEnd;
    });
    const thisWeekTotal = thisWeekSessions.reduce((acc, s) => acc + s.totalHours, 0);

    return {
      total: total.toFixed(1),
      avg: avg.toFixed(1),
      max: max.toFixed(1),
      min: min === Infinity ? '0' : min.toFixed(1),
      thisWeek: thisWeekTotal.toFixed(1)
    };
  }, [analyticsData, sessions]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950">
        <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Auth />;
  }

  const exportToCSV = () => {
    const headers = ['التاريخ', 'وقت الدخول', 'وقت الخروج', 'إجمالي الساعات', 'ملاحظات'];
    const rows = sessions.map(s => [
      s.date,
      format(parseISO(s.clockIn), 'HH:mm:ss'),
      s.clockOut ? format(parseISO(s.clockOut), 'HH:mm:ss') : '-',
      s.totalHours.toFixed(2),
      s.notes || ''
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(r => r.join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `work_sessions_${format(new Date(), 'yyyy-MM-dd')}.csv`;
    link.click();
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Navigation */}
      <nav className="glass-card m-2 md:m-4 px-4 md:px-6 py-3 md:py-4 flex flex-col md:flex-row items-center justify-between sticky top-2 md:top-4 z-50 gap-4">
        {/* Right: Tabs (Visually Right in RTL) */}
        <div className="flex items-center gap-1 sm:gap-2 bg-slate-950/50 p-1 rounded-xl border border-slate-800 order-2 md:order-3 w-full md:w-auto overflow-x-auto no-scrollbar">
          <button 
            onClick={() => setActiveTab('tracker')}
            className={cn(
              "flex-1 md:flex-none px-3 sm:px-4 py-2 rounded-lg transition-all flex items-center justify-center gap-2 text-xs sm:text-sm font-medium whitespace-nowrap",
              activeTab === 'tracker' ? "bg-blue-600 text-white shadow-md" : "text-slate-400 hover:text-slate-200"
            )}
          >
            <Clock className="w-3 h-3 sm:w-4 h-4" />
            المتتبع
          </button>
          <button 
            onClick={() => setActiveTab('history')}
            className={cn(
              "flex-1 md:flex-none px-3 sm:px-4 py-2 rounded-lg transition-all flex items-center justify-center gap-2 text-xs sm:text-sm font-medium whitespace-nowrap",
              activeTab === 'history' ? "bg-blue-600 text-white shadow-md" : "text-slate-400 hover:text-slate-200"
            )}
          >
            <History className="w-3 h-3 sm:w-4 h-4" />
            السجل
          </button>
          <button 
            onClick={() => setActiveTab('analytics')}
            className={cn(
              "flex-1 md:flex-none px-3 sm:px-4 py-2 rounded-lg transition-all flex items-center justify-center gap-2 text-xs sm:text-sm font-medium whitespace-nowrap",
              activeTab === 'analytics' ? "bg-blue-600 text-white shadow-md" : "text-slate-400 hover:text-slate-200"
            )}
          >
            <BarChart3 className="w-3 h-3 sm:w-4 h-4" />
            الإحصائيات
          </button>
        </div>

        {/* Center: Date & Time */}
        <div className="hidden lg:flex flex-col items-center text-center order-2">
          <div className="text-xs font-bold uppercase tracking-widest text-blue-500 mb-0.5">
            {format(currentTime, 'EEEE', { locale: ar })}
          </div>
          <div className="text-lg font-mono font-bold text-slate-100 flex items-center gap-3">
            <span>{format(currentTime, 'dd MMMM yyyy', { locale: ar })}</span>
            <span className="w-px h-4 bg-slate-800" />
            <span className="text-blue-400">{format(currentTime, 'HH:mm:ss')}</span>
          </div>
        </div>

        {/* Left: Logo & Name (Visually Left in RTL) */}
        <div className="flex items-center justify-between w-full md:w-auto order-1">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-blue-600 rounded-lg md:rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Timer className="text-white w-5 h-5 md:w-6 h-6" />
            </div>
            <h1 className="text-lg md:text-xl font-bold tracking-tight">TimyKeeper</h1>
          </div>
          
          <div className="flex items-center gap-4 mr-4">
            <div className="hidden sm:flex items-center gap-2 text-slate-400">
              <User className="w-4 h-4" />
              <span className="text-xs">{user.email}</span>
            </div>
            <button 
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-red-400 transition-colors"
              title="تسجيل الخروج"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile Time Display */}
          <div className="lg:hidden text-right">
            <p className="text-[10px] font-bold text-blue-500 uppercase">{format(currentTime, 'EEEE', { locale: ar })}</p>
            <p className="text-sm font-mono font-bold text-blue-400">{format(currentTime, 'HH:mm')}</p>
          </div>
        </div>
      </nav>

      <main className="flex-1 container mx-auto px-4 pb-12 max-w-5xl">
        <AnimatePresence mode="wait">
          {activeTab === 'tracker' && (
            <motion.div 
              key="tracker"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              {/* Date Bar */}
              <div className="glass-card py-3 md:py-4 px-4 md:px-6 flex items-center justify-center text-center border-blue-500/10 bg-blue-500/5">
                <div className="flex items-center gap-2 md:gap-3 text-base md:text-xl font-medium text-slate-200">
                  <Calendar className="w-4 h-4 md:w-5 md:h-5 text-blue-500" />
                  <span>{format(currentTime, 'EEEE', { locale: ar })}</span>
                  <span className="w-1 h-1 rounded-full bg-slate-700" />
                  <span>{format(currentTime, 'dd MMMM yyyy', { locale: ar })}</span>
                </div>
              </div>

              {/* Main Timer Card */}
              <div className="glass-card p-6 md:p-12 flex flex-col items-center justify-center text-center relative overflow-hidden">
                <div className="mb-6 md:mb-8">
                  <span className={cn(
                    "px-3 md:px-4 py-1 md:py-1.5 rounded-full text-[10px] md:text-xs font-bold uppercase tracking-widest border",
                    status === 'active' ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" :
                    status === 'paused' ? "bg-amber-500/10 text-amber-500 border-amber-500/20" :
                    "bg-slate-500/10 text-slate-400 border-slate-500/20"
                  )}>
                    {status === 'active' ? 'جاري العمل' : status === 'paused' ? 'متوقف مؤقتاً' : 'جاهز للبدء'}
                  </span>
                </div>

                <div className="text-5xl sm:text-6xl md:text-8xl font-mono font-bold tracking-tighter mb-8 tabular-nums text-slate-100">
                  {formatDuration(elapsedSeconds)}
                </div>

                <div className="flex flex-wrap justify-center gap-3 md:gap-4 w-full">
                  {status === 'idle' ? (
                    <button onClick={handleClockIn} className="btn-primary text-base md:text-lg px-6 md:px-8 py-3 md:py-4 w-full sm:w-auto justify-center">
                      <Play className="w-5 h-5 md:w-6 h-6 fill-current" />
                      تسجيل الدخول
                    </button>
                  ) : (
                    <>
                      {status === 'active' ? (
                        <button onClick={handlePause} className="btn-secondary text-base md:text-lg px-6 md:px-8 py-3 md:py-4 flex-1 sm:flex-none justify-center">
                          <Pause className="w-5 h-5 md:w-6 h-6 fill-current" />
                          إيقاف مؤقت
                        </button>
                      ) : (
                        <button onClick={handleResume} className="btn-success text-base md:text-lg px-6 md:px-8 py-3 md:py-4 flex-1 sm:flex-none justify-center">
                          <Play className="w-5 h-5 md:w-6 h-6 fill-current" />
                          استئناف
                        </button>
                      )}
                      <button onClick={handleClockOut} className="btn-danger text-base md:text-lg px-6 md:px-8 py-3 md:py-4 flex-1 sm:flex-none justify-center">
                        <Square className="w-5 h-5 md:w-6 h-6 fill-current" />
                        تسجيل الخروج
                      </button>
                    </>
                  )}
                </div>

                {currentSession && (
                  <div className="mt-8 w-full max-w-md">
                    <label className="text-slate-500 text-sm mb-2 block text-right">ملاحظات الجلسة</label>
                    <textarea 
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="ماذا تنجز الآن؟"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-4 text-slate-200 focus:border-blue-500 outline-none transition-all resize-none h-24"
                    />
                  </div>
                )}

                {currentSession && (
                  <div className="mt-12 grid grid-cols-2 gap-8 w-full max-w-md border-t border-slate-800 pt-8">
                    <div className="text-right">
                      <p className="text-slate-500 text-sm mb-1">وقت الدخول</p>
                      <p className="text-xl font-medium">{format(parseISO(currentSession.clockIn!), 'HH:mm:ss')}</p>
                    </div>
                    <div className="text-left">
                      <p className="text-slate-500 text-sm mb-1">التاريخ</p>
                      <p className="text-xl font-medium">{format(new Date(), 'dd MMMM yyyy', { locale: ar })}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Daily Summary */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="glass-card p-6 flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center">
                    <Clock className="text-blue-500 w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-slate-500 text-sm">إجمالي ساعات اليوم</p>
                    <p className="text-2xl font-bold">{todayTotalHours.toFixed(2)} ساعة</p>
                  </div>
                </div>
                
                <div className="glass-card p-6 flex items-center gap-4">
                  <div className="w-12 h-12 bg-emerald-500/10 rounded-xl flex items-center justify-center">
                    <Calendar className="text-emerald-500 w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-slate-500 text-sm">جلسات اليوم</p>
                    <p className="text-2xl font-bold">
                      {sessions.filter(s => s.date === format(new Date(), 'yyyy-MM-dd')).length + (status !== 'idle' ? 1 : 0)}
                    </p>
                  </div>
                </div>

                <div className="glass-card p-6 flex items-center gap-4">
                  <div className="w-12 h-12 bg-purple-500/10 rounded-xl flex items-center justify-center">
                    <BarChart3 className="text-purple-500 w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-slate-500 text-sm">متوسط الأسبوع</p>
                    <p className="text-2xl font-bold">{stats.avg} ساعة</p>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'history' && (
            <motion.div 
              key="history"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-2">
                <h2 className="text-xl md:text-2xl font-bold">سجل الجلسات</h2>
                <div className="flex gap-2 w-full sm:w-auto">
                  <button 
                    onClick={handleManualAdd}
                    className="btn-primary btn-sm flex-1 sm:flex-none justify-center"
                  >
                    <Plus className="w-4 h-4" />
                    إضافة يدوية
                  </button>
                  <button 
                    onClick={exportToCSV}
                    className="btn-secondary btn-sm flex-1 sm:flex-none justify-center"
                  >
                    <Download className="w-4 h-4" />
                    تصدير CSV
                  </button>
                </div>
              </div>

              <div className="space-y-3 md:space-y-4">
                {sessions.length === 0 ? (
                  <div className="glass-card p-12 text-center text-slate-500">
                    <History className="w-12 h-12 mx-auto mb-4 opacity-20" />
                    <p>لا يوجد سجلات حتى الآن</p>
                  </div>
                ) : (
                  sessions.map((session) => (
                    <div key={session.id} className="glass-card p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 group relative">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 md:w-12 md:h-12 bg-slate-800 rounded-lg md:rounded-xl flex flex-col items-center justify-center text-[10px] md:text-xs">
                          <span className="font-bold">{format(parseISO(session.clockIn), 'dd')}</span>
                          <span className="text-slate-500">{format(parseISO(session.clockIn), 'MMM', { locale: ar })}</span>
                        </div>
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-medium text-sm md:text-base">{format(parseISO(session.clockIn), 'HH:mm')}</span>
                            <ChevronLeft className="w-3 h-3 md:w-4 h-4 text-slate-600" />
                            <span className="font-medium text-sm md:text-base">{session.clockOut ? format(parseISO(session.clockOut), 'HH:mm') : '--:--'}</span>
                          </div>
                          <p className="text-xs md:text-sm text-slate-500">
                            {session.pauses.length > 0 ? `${session.pauses.length} فترات توقف` : 'عمل متواصل'}
                          </p>
                        </div>
                      </div>

                      {/* Session Notes */}
                      {session.notes && (
                        <div className="flex-1 md:px-6">
                          <div className="bg-slate-950/40 rounded-xl p-3 border border-slate-800/50">
                            <div className="flex items-center gap-2 mb-1">
                              <Edit3 className="w-3 h-3 text-blue-500/50" />
                              <span className="text-[10px] text-slate-500 uppercase tracking-wider">الملاحظات</span>
                            </div>
                            <p className="text-sm text-slate-300 italic line-clamp-2">"{session.notes}"</p>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between md:justify-end gap-6">
                        <div className="text-right">
                          <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">المدة الإجمالية</p>
                          <p className="text-lg md:text-xl font-bold text-blue-400">{session.totalHours.toFixed(2)} ساعة</p>
                        </div>
                        <div className="flex items-center gap-1 md:gap-2">
                          <button 
                            onClick={() => setEditingSession(session)}
                            className="w-9 h-9 md:w-10 md:h-10 rounded-lg flex items-center justify-center text-slate-500 hover:text-blue-500 hover:bg-blue-500/10 transition-all md:opacity-0 md:group-hover:opacity-100"
                          >
                            <Edit3 className="w-4 h-4 md:w-5 md:h-5" />
                          </button>
                          <button 
                            onClick={() => setSessionToDelete(session.id)}
                            className="w-9 h-9 md:w-10 md:h-10 rounded-lg flex items-center justify-center text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-all md:opacity-0 md:group-hover:opacity-100"
                          >
                            <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Edit Modal */}
              <AnimatePresence>
                {editingSession && (
                  <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => setEditingSession(null)}
                      className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
                    />
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: 20 }}
                      className="glass-card p-8 w-full max-w-lg relative z-10"
                    >
                      <h3 className="text-xl font-bold mb-6">تعديل الجلسة</h3>
                      <div className="space-y-4">
                        <div>
                          <label className="text-slate-500 text-sm mb-1 block">ملاحظات</label>
                          <textarea 
                            value={editingSession.notes || ''}
                            onChange={(e) => setEditingSession({...editingSession, notes: e.target.value})}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-4 text-slate-200 focus:border-blue-500 outline-none transition-all resize-none h-32"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-slate-500 text-sm mb-1 block">إجمالي الساعات</label>
                            <input 
                              type="number"
                              step="0.01"
                              value={editingSession.totalHours}
                              onChange={(e) => setEditingSession({...editingSession, totalHours: parseFloat(e.target.value) || 0})}
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-slate-200 focus:border-blue-500 outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-slate-500 text-sm mb-1 block">التاريخ</label>
                            <input 
                              type="date"
                              value={editingSession.date}
                              onChange={(e) => setEditingSession({...editingSession, date: e.target.value})}
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-slate-200 focus:border-blue-500 outline-none"
                            />
                          </div>
                        </div>
                      </div>
                      <div className="flex justify-end gap-3 mt-8">
                        <button onClick={() => setEditingSession(null)} className="btn-secondary">إلغاء</button>
                        <button onClick={() => updateSession(editingSession)} className="btn-primary">حفظ التغييرات</button>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* Delete Confirmation Modal */}
              <AnimatePresence>
                {sessionToDelete && (
                  <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => setSessionToDelete(null)}
                      className="absolute inset-0 bg-slate-950/90 backdrop-blur-md"
                    />
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: 20 }}
                      className="glass-card p-8 w-full max-w-sm relative z-10 text-center border-red-500/20"
                    >
                      <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                        <Trash2 className="w-8 h-8 text-red-500" />
                      </div>
                      <h3 className="text-xl font-bold mb-2">حذف الجلسة</h3>
                      <p className="text-slate-400 mb-8">هل أنت متأكد من حذف هذه الجلسة؟ لا يمكن التراجع عن هذا الإجراء.</p>
                      
                      <div className="flex flex-col gap-3">
                        <button 
                          onClick={() => deleteSession(sessionToDelete)} 
                          className="btn-danger w-full justify-center py-3"
                        >
                          تأكيد الحذف
                        </button>
                        <button 
                          onClick={() => setSessionToDelete(null)} 
                          className="btn-secondary w-full justify-center py-3"
                        >
                          إلغاء
                        </button>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {activeTab === 'analytics' && (
            <motion.div 
              key="analytics"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-8"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <h2 className="text-xl md:text-2xl font-bold">تحليلات الأداء</h2>
                <div className="flex items-center gap-1 sm:gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800 overflow-x-auto no-scrollbar">
                  {[
                    { label: '7 أيام', value: 7 },
                    { label: '30 يوم', value: 30 },
                    { label: '3 أشهر', value: 90 },
                    { label: '6 أشهر', value: 180 }
                  ].map((range) => (
                    <button
                      key={range.value}
                      onClick={() => setAnalyticsRange(range.value as any)}
                      className={cn(
                        "px-2 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-medium transition-all whitespace-nowrap",
                        analyticsRange === range.value 
                          ? "bg-blue-600 text-white shadow-sm" 
                          : "text-slate-400 hover:text-slate-200"
                      )}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                <div className="glass-card p-4 md:p-6">
                  <p className="text-slate-500 text-[10px] md:text-xs uppercase tracking-wider mb-2">إجمالي الفترة</p>
                  <p className="text-2xl md:text-3xl font-bold text-blue-500">{stats.total}</p>
                  <p className="text-[10px] md:text-xs text-slate-400 mt-1">ساعة عمل</p>
                </div>
                <div className="glass-card p-4 md:p-6 border-blue-500/20 bg-blue-500/5">
                  <p className="text-blue-500 text-[10px] md:text-xs uppercase tracking-wider mb-2 font-bold">هذا الأسبوع</p>
                  <p className="text-2xl md:text-3xl font-bold text-blue-400">{stats.thisWeek}</p>
                  <p className="text-[10px] md:text-xs text-slate-400 mt-1">ساعة عمل</p>
                </div>
                <div className="glass-card p-4 md:p-6">
                  <p className="text-slate-500 text-[10px] md:text-xs uppercase tracking-wider mb-2">المتوسط اليومي</p>
                  <p className="text-2xl md:text-3xl font-bold text-emerald-500">{stats.avg}</p>
                  <p className="text-[10px] md:text-xs text-slate-400 mt-1">ساعة / يوم</p>
                </div>
                <div className="glass-card p-4 md:p-6">
                  <p className="text-slate-500 text-[10px] md:text-xs uppercase tracking-wider mb-2">أعلى يوم</p>
                  <p className="text-2xl md:text-3xl font-bold text-purple-500">{stats.max}</p>
                  <p className="text-[10px] md:text-xs text-slate-400 mt-1">ساعة عمل</p>
                </div>
              </div>

              <div className="glass-card p-4 md:p-8">
                <h3 className="text-base md:text-lg font-medium mb-6 md:mb-8 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 md:w-5 md:h-5 text-blue-500" />
                  ساعات العمل في الفترة المحددة
                </h3>
                <div className="h-[250px] md:h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analyticsData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                      <XAxis 
                        dataKey="date" 
                        stroke="#64748b" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false}
                        reversed={true}
                      />
                      <YAxis 
                        stroke="#64748b" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false}
                        tickFormatter={(value) => `${value}h`}
                        orientation="right"
                      />
                      <Tooltip 
                        cursor={{ fill: '#1e293b', opacity: 0.4 }}
                        contentStyle={{ 
                          backgroundColor: '#0f172a', 
                          border: '1px solid #334155',
                          borderRadius: '12px',
                          color: '#f1f5f9',
                          textAlign: 'right'
                        }}
                        itemStyle={{ color: '#3b82f6', textAlign: 'right' }}
                      />
                      <Bar 
                        dataKey="hours" 
                        radius={[6, 6, 0, 0]}
                        barSize={40}
                      >
                        {analyticsData.map((entry, index) => (
                          <Cell 
                            key={`cell-${index}`} 
                            fill={entry.hours > 0 ? '#3b82f6' : '#1e293b'} 
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="py-8 text-center text-slate-600 text-sm border-t border-slate-900">
        <p>TimyKeeper &copy; {new Date().getFullYear()} - متتبع وقت العمل الشخصي</p>
      </footer>
    </div>
  );
};

export default App;
