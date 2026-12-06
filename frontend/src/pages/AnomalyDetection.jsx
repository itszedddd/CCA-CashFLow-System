import { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert, ShieldCheck, AlertTriangle, CheckCircle2,
  RefreshCw, Search, Filter, Info, Eye, Check, X,
  FileCheck, ArrowRight, Sparkles, TrendingUp, Cpu, FileText,
  ChevronLeft, ChevronRight
} from 'lucide-react';
import api from '../api';
import Modal from '../components/Modal';
import { useToast } from '../components/Toast';

const formatPeso = (val) =>
  `₱${Number(val || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;

export default function AnomalyDetection() {
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const [filterLevel, setFilterLevel] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [cashierNotes, setCashierNotes] = useState('');
  const [pendingResolutionAction, setPendingResolutionAction] = useState(null);
  const tableContainerRef = useRef(null);
  const addToast = useToast();

  const currentUser = (() => {
    try {
      return JSON.parse(localStorage.getItem('cca_cf_user') || '{}');
    } catch {
      return {};
    }
  })();
  const isAdmin = (currentUser?.role || '').toLowerCase() === 'admin';

  useEffect(() => {
    fetchSummary();
  }, []);

  useEffect(() => {
    fetchTransactions();
  }, [filterLevel, filterStatus, search, page]);

  const fetchSummary = async () => {
    try {
      const res = await api.get('/ai/anomaly/summary');
      setSummary(res.data);
    } catch (err) {
      console.error('Failed to load anomaly summary', err);
    }
  };

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const params = {
        skip: page * 15,
        limit: 15,
      };
      if (filterLevel !== 'All') params.level = filterLevel;
      if (filterStatus !== 'All') params.status = filterStatus;
      if (search) params.search = search;

      const res = await api.get('/ai/anomaly/transactions', { params });
      setTransactions(res.data.items);
      setTotal(res.data.total);
    } catch (err) {
      console.error('Failed to load transactions', err);
    } finally {
      setLoading(false);
    }
  };

  const handleScanAll = async () => {
    setScanning(true);
    try {
      const res = await api.post('/ai/anomaly/scan-all');
      setSummary(res.data);
      addToast(`ML Anomaly Scan finished. Scanned ${res.data.total_analyzed} transactions!`, 'success');
      fetchTransactions();
    } catch (err) {
      addToast('Failed to execute ML anomaly scan', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleResolve = async (incomeId, action) => {
    try {
      await api.put(`/ai/anomaly/resolve/${incomeId}`, {
        action,
        cashier_notes: cashierNotes || 'Verified and confirmed against source records by Cashier',
      });
      addToast(
        action === 'verify_clear'
          ? 'Transaction verified & marked as Cleared'
          : 'Transaction flagged for manual correction',
        'info'
      );
      setTransactions((prev) =>
        prev.map((t) =>
          t.id === incomeId
            ? {
                ...t,
                anomaly_status: action === 'verify_clear' ? 'Verified_Cleared' : 'Pending_Correction',
                envelope_verified: action === 'verify_clear' ? 1 : t.envelope_verified,
                anomaly_level: action === 'verify_clear' ? 'Low' : t.anomaly_level,
                anomaly_score: action === 'verify_clear' ? 0.0 : t.anomaly_score,
                cashier_notes: cashierNotes || t.cashier_notes,
              }
            : t
        )
      );
      setSelectedTx(null);
      setCashierNotes('');
      setPendingResolutionAction(null);
      fetchTransactions();
      fetchSummary();
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to update resolution status', 'error');
    }
  };

  const handleToggleEnvelope = async (incomeId, currentStatus) => {
    const nextStatus = currentStatus === 1 ? 0 : 1;
    try {
      await api.put(`/ai/anomaly/envelope-verify/${incomeId}`, {
        status: nextStatus,
        cashier_notes: nextStatus === 1 ? 'Verified in student brown envelope' : 'Marked pending envelope check',
      });
      setTransactions((prev) =>
        prev.map((t) =>
          t.id === incomeId
            ? { ...t, envelope_verified: nextStatus }
            : t
        )
      );
      addToast(
        nextStatus === 1
          ? 'Physical record verified in Student Brown Envelope'
          : 'Envelope status set to Pending',
        'success'
      );
      fetchTransactions();
    } catch (err) {
      addToast('Failed to update envelope status', 'error');
    }
  };

  const getBadgeForLevel = (level, score) => {
    switch (level) {
      case 'High':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
            Critical ({score})
          </span>
        );
      case 'Medium':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <AlertTriangle className="w-3 h-3 text-amber-600" />
            Moderate ({score})
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Healthy ({score})
          </span>
        );
    }
  };

  const totalPages = Math.ceil(total / 15);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="p-2 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-300 border border-brand-100 dark:border-brand-800">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-300 font-cinzel">
                Machine Learning Intelligence
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-800 dark:text-white font-cinzel tracking-tight">
                ML-Based Anomaly Detection &amp; Ledger Intelligence
              </h2>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 self-start md:self-auto shadow-sm">
          <span className="inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
          <div className="text-left">
            <p className="text-[10px] font-black uppercase font-cinzel tracking-wider leading-none">
              Autonomous AI Active
            </p>
          </div>
        </div>
      </div>

      <div className="bg-brand-900 dark:bg-slate-950 text-white rounded-3xl p-5 sm:p-6 shadow-sm border border-brand-800/60">
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="w-4 h-4 text-brand-400" />
          <h3 className="text-xs font-bold uppercase tracking-widest font-cinzel text-brand-200">
            Integrated AI Intelligence Framework (Demonstrated Core Capabilities)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-brand-300 font-cinzel">1. Reasoning</span>
            <p className="font-bold text-white mt-1">Constraint Conformance</p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-brand-300 font-cinzel">2. Learning</span>
            <p className="font-bold text-white mt-1">Adaptive Contamination</p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-brand-300 font-cinzel">3. Perception</span>
            <p className="font-bold text-white mt-1">Irregularity Recognition</p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-brand-300 font-cinzel">4. Problem-Solving</span>
            <p className="font-bold text-white mt-1">Linguistic Directives</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-cinzel">
              Ledger Health Index
            </span>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="my-1">
            <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-800 dark:text-white">
              {summary ? `${summary.health_score}%` : '—'}
            </h3>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1">
              {summary ? `${summary.healthy_count} of ${summary.total_analyzed} normal` : 'Analyzing records...'}
            </p>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden mt-2">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all duration-700"
              style={{ width: `${summary ? summary.health_score : 0}%` }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-cinzel">
              High Risk Anomalies
            </span>
            <span className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </span>
          </div>
          <div className="my-1">
            <h3 className="text-2xl sm:text-3xl font-extrabold text-rose-600 dark:text-rose-400">
              {summary ? summary.high_count : '—'}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">
              Score 70–100 • Critical verification needed
            </p>
          </div>
          <span className="text-[10px] text-rose-500 dark:text-rose-400 font-semibold">Priority Review</span>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-cinzel">
              Moderate Variations
            </span>
            <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <div className="my-1">
            <h3 className="text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              {summary ? summary.moderate_count : '—'}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">
              Score 40–69 • Partial payments & timing
            </p>
          </div>
          <span className="text-[10px] text-amber-500 font-semibold">Verification Recommended</span>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-cinzel">
              Target Objective Goal
            </span>
            <span className="w-8 h-8 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="my-1">
            <h3 className="text-2xl sm:text-3xl font-extrabold text-brand-600 dark:text-brand-300">
              0.0%
            </h3>
          </div>
          <span className="text-[10px] text-brand-600 dark:text-brand-300 font-semibold">Manuscript Alignment</span>
        </div>
      </div>

      <div className="bg-slate-900 text-white rounded-3xl p-6 shadow-md border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-brand-400" />
            <h4 className="text-sm font-bold uppercase tracking-wider font-cinzel">
              3-Level Anomaly Scoring Thresholds (System Standard)
            </h4>
          </div>
          <span className="text-xs text-slate-400">
            Model: Scikit-Learn IsolationForest + Deterministic Rule Heuristics
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-4 rounded-2xl bg-emerald-950/40 border border-emerald-800/60">
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-emerald-400 uppercase tracking-wider font-cinzel">
                Level 1: Healthy / Normal
              </span>
              <span className="font-mono font-bold text-emerald-300">0 – 39</span>
            </div>
            <p className="text-slate-300 text-[11px] leading-relaxed">
              Standard payments that match CCA official fee brackets (e.g. ₱5,700 registration, ₱1,906 monthly tuition). No cashier intervention required.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-800/60">
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-amber-400 uppercase tracking-wider font-cinzel">
                Level 2: Moderate Risk
              </span>
              <span className="font-mono font-bold text-amber-300">40 – 69</span>
            </div>
            <p className="text-slate-300 text-[11px] leading-relaxed">
              Unusual installment amounts, partial payments without remaining balance log, or payment date variances. Cashier should check student brown envelope.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-800/60">
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-rose-400 uppercase tracking-wider font-cinzel">
                Level 3: Critical Anomaly
              </span>
              <span className="font-mono font-bold text-rose-300">70 – 100</span>
            </div>
            <p className="text-slate-300 text-[11px] leading-relaxed">
              Drastic overpayment amounts, possible fee misclassification (e.g. tuition entered under energy fee), or repeated void adjustments.
            </p>
          </div>
        </div>
      </div>

      {summary?.generative_insights && (
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-3">
            <div className="p-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-white uppercase font-cinzel tracking-wider">
              Generative AI Financial Insights & Actionable Directives
            </h3>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
            {summary.generative_insights.summary}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-bold uppercase tracking-wider font-cinzel text-slate-500 dark:text-slate-400 block mb-2">
                Identified Pattern Findings
              </span>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {summary.generative_insights.key_findings.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-brand-500 font-bold">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-700/80 shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider font-cinzel text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  Highlighted AI Suggestions &amp; Recommended Actions
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-cinzel uppercase">
                  Priority Guide
                </span>
              </div>
              <ul className="space-y-2 text-xs text-slate-800 dark:text-amber-100">
                {summary.generative_insights.cashier_action_items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-amber-200/60 dark:border-amber-800/40">
                    <span className="w-5 h-5 rounded-md bg-amber-500 text-white font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span className="font-medium leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col lg:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700/60 p-1 rounded-xl text-xs">
            {['All', 'High', 'Medium', 'Low'].map((lvl) => (
              <button
                key={lvl}
                onClick={() => {
                  setFilterLevel(lvl);
                  setPage(0);
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  filterLevel === lvl
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                {lvl === 'All' ? 'All Risks' : `${lvl} Risk`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700/60 p-1 rounded-xl text-xs">
            {[
              { id: 'All', label: 'All Status' },
              { id: 'Flagged', label: 'Flagged Only' },
              { id: 'Verified_Cleared', label: 'Cleared' },
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => {
                  setFilterStatus(st.id);
                  setPage(0);
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  filterStatus === st.id
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search student, OR#, particulars..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-700/60 border border-slate-200 dark:border-slate-600 rounded-xl text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
          />
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold font-cinzel uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Scanned Collection Ledger
            </span>
            <span className="text-[10px] font-semibold text-slate-400">
              ({total} Total Records)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] uppercase font-cinzel font-bold text-slate-400 hidden sm:inline">
              Scroll Ledger:
            </span>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700/60 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => tableContainerRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition cursor-pointer shadow-xs"
                title="Scroll Left"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => tableContainerRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition cursor-pointer shadow-xs"
                title="Scroll Right to Actions"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <span className="text-[10px] uppercase font-cinzel font-bold text-slate-400">
              Sorted by Anomaly Score
            </span>
          </div>
        </div>

        <div role="region" aria-label="anomaly detection data table 1" tabIndex={0} ref={tableContainerRef} className="overflow-x-auto ledger-scrollbar pb-3">
          <table className="w-full text-left border-collapse text-xs min-w-[950px]"><caption className="sr-only">anomaly detection records table 1</caption>
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-100 dark:border-slate-700 text-[11px] font-bold font-cinzel text-slate-400 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4">OR # & Date</th>
                <th scope="col" className="py-3 px-4">Student / Payer</th>
                <th scope="col" className="py-3 px-4">Category</th>
                <th scope="col" className="py-3 px-4 text-right">Amount Paid</th>
                <th scope="col" className="py-3 px-4 text-right">Expected Fee</th>
                <th scope="col" className="py-3 px-4 text-center">Envelope Status</th>
                <th scope="col" className="py-3 px-4 text-center">3-Level Risk</th>
                <th scope="col" className="py-3 px-4">AI Suggestion</th>
                <th scope="col" className="py-3 px-4 text-center">Resolution</th>
                <th scope="col" className="py-3 px-4 text-center sticky right-0 bg-slate-50 dark:bg-slate-800/95 backdrop-blur-xs z-10 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.08)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
              {loading ? (
                <tr>
                  <td colSpan="10" className="py-12 text-center text-slate-400">
                    <div className="w-6 h-6 border-2 border-brand-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Evaluating transactions with ML model...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan="10" className="py-12 text-center text-slate-400">
                    No transactions found matching criteria.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr
                    key={tx.id}
                    className={`hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors ${
                      tx.anomaly_status === 'Verified_Cleared'
                        ? 'bg-emerald-50/20 dark:bg-emerald-950/10'
                        : tx.anomaly_level === 'High'
                        ? 'bg-rose-50/20 dark:bg-rose-950/10'
                        : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono font-bold text-slate-700 dark:text-slate-300">
                      <div>{tx.or_number || '—'}</div>
                      <div className="text-[10px] font-normal text-slate-400">
                        {new Date(tx.date_recorded).toLocaleDateString('en-PH', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800 dark:text-white">
                        {tx.payer_name}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate max-w-xs">
                        {tx.description}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                        {tx.category_name}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right font-bold font-mono text-slate-800 dark:text-white">
                      {formatPeso(tx.amount)}
                      {tx.is_partial === 1 && (
                        <span className="block text-[9px] text-amber-500 font-sans font-semibold">
                          Partial (Bal: {formatPeso(tx.remaining_balance)})
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400">
                      {tx.expected_amount ? formatPeso(tx.expected_amount) : '—'}
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleToggleEnvelope(tx.id, tx.envelope_verified)}
                        title="Click to toggle Brown Envelope physical verification"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold transition cursor-pointer ${
                          tx.envelope_verified === 1 || tx.anomaly_status === 'Verified_Cleared'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400 hover:bg-emerald-50'
                        }`}
                      >
                        <FileCheck className="w-3 h-3" />
                        {tx.envelope_verified === 1 || tx.anomaly_status === 'Verified_Cleared'
                          ? 'Verified in Envelope'
                          : 'Pending Check'}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {tx.anomaly_status === 'Verified_Cleared' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Cleared (0)
                        </span>
                      ) : (
                        getBadgeForLevel(tx.anomaly_level, tx.anomaly_score)
                      )}
                    </td>

                    <td className="py-3 px-4 max-w-[220px]">
                      {tx.recommendations?.[0] ? (
                        <div className="flex items-center gap-1.5" title={tx.recommendations[0]}>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              tx.anomaly_status === 'Verified_Cleared'
                                ? 'bg-emerald-500'
                                : tx.anomaly_level === 'High'
                                ? 'bg-rose-500'
                                : tx.anomaly_level === 'Medium'
                                ? 'bg-amber-500'
                                : 'bg-slate-400'
                            }`}
                          />
                          <span
                            className={`text-[11px] truncate ${
                              tx.anomaly_status === 'Verified_Cleared'
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : tx.anomaly_level === 'High' || tx.anomaly_level === 'Medium'
                                ? 'text-amber-800 dark:text-amber-300 font-medium'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {tx.recommendations[0]}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">No action required</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center">
                      {tx.anomaly_status === 'Verified_Cleared' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-1 rounded-md border border-emerald-200 dark:border-emerald-800">
                          <Check className="w-3 h-3 text-emerald-600" /> Cleared
                        </span>
                      ) : tx.anomaly_status === 'Pending_Correction' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded-md">
                          For Correction
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">
                          {tx.anomaly_level === 'Low' ? 'Normal' : 'Pending Review'}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center sticky right-0 bg-white dark:bg-slate-800 z-10 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.08)]">
                      <button
                        onClick={() => {
                          setSelectedTx(tx);
                          setCashierNotes(tx.cashier_notes || '');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 transition cursor-pointer"
                      >
                        <Info className="w-3.5 h-3.5" />
                        Details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="p-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {page + 1} of {totalPages}
            </span>
            <div className="flex items-center space-x-1">
              <button
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
              >
                Previous
              </button>
              <button
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedTx && (
        <Modal
          isOpen={!!selectedTx}
          onClose={() => {
            setSelectedTx(null);
            setPendingResolutionAction(null);
          }}
          title={`AI Anomaly Diagnostics • ${selectedTx.or_number || 'Transaction'}`}
          maxWidth="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Student</span>
                <span className="font-bold text-slate-800 dark:text-white">{selectedTx.payer_name}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Category</span>
                <span className="font-semibold text-slate-700 dark:text-slate-200">{selectedTx.category_name}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Amount Paid</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatPeso(selectedTx.amount)}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Expected Fee</span>
                <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                  {selectedTx.expected_amount ? formatPeso(selectedTx.expected_amount) : 'N/A'}
                </span>
              </div>
            </div>

            {selectedTx.anomaly_status === 'Verified_Cleared' ? (
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div>
                    <span className="text-xs font-bold uppercase font-cinzel text-emerald-800 dark:text-emerald-300 block">
                      Transaction Verified &amp; Cleared (Healthy)
                    </span>
                    <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                      {selectedTx.cashier_notes || 'Confirmed compliant against physical envelope records.'}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-[10px] font-extrabold uppercase font-cinzel bg-emerald-200/80 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200 shrink-0">
                  Cleared
                </span>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-brand-50/60 dark:bg-brand-950/40 border border-brand-100 dark:border-brand-900/50 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase font-cinzel text-brand-900 dark:text-brand-200">
                      Anomaly Score: {selectedTx.anomaly_score} / 100
                    </span>
                    {getBadgeForLevel(selectedTx.anomaly_level, selectedTx.anomaly_score)}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Threshold: {selectedTx.anomaly_level === 'High' ? 'Critical (70–100)' : selectedTx.anomaly_level === 'Medium' ? 'Moderate (40–69)' : 'Healthy (0–39)'}
                  </p>
                </div>

                <div className="w-full sm:w-48 bg-slate-200 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      selectedTx.anomaly_level === 'High'
                        ? 'bg-rose-500'
                        : selectedTx.anomaly_level === 'Medium'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${selectedTx.anomaly_score}%` }}
                  />
                </div>
              </div>
            )}

            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider font-cinzel text-slate-600 dark:text-slate-300 block mb-2">
                Why was this flagged by the ML Model?
              </span>
              <div className="space-y-2">
                {selectedTx.reasons && selectedTx.reasons.length > 0 ? (
                  selectedTx.reasons.map((r, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      <span className="text-slate-700 dark:text-slate-300 leading-relaxed">{r}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-400 italic">No specific anomalies detected.</p>
                )}
              </div>
            </div>

            {selectedTx.recommendations && selectedTx.recommendations.length > 0 && (
              <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-700/80">
                <span className="text-[11px] font-bold uppercase tracking-wider font-cinzel text-amber-900 dark:text-amber-300 flex items-center gap-1.5 mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Highlighted AI Suggestions &amp; Verification Steps
                </span>
                <div className="space-y-1.5">
                  {selectedTx.recommendations.map((rec, i) => (
                    <div key={i} className="flex items-start gap-2 text-amber-950 dark:text-amber-100 font-medium">
                      <ArrowRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>{rec}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1 pt-2">
              <label
                htmlFor="cashier-anomaly-notes"
                className="text-[11px] font-bold uppercase font-cinzel tracking-wider text-slate-500"
              >
                Cashier Review Notes / Physical Envelope Verification Log
              </label>
              <textarea
                id="cashier-anomaly-notes"
                rows={2}
                value={cashierNotes}
                onChange={(e) => {
                  setCashierNotes(e.target.value);
                  setPendingResolutionAction(null);
                }}
                placeholder="e.g. Cross-checked with student brown envelope. Payment verified for 2 months advance tuition."
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            {isAdmin ? (
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Eye className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                  View-Only Access (Cashier resolves anomaly flags)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTx(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-white font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : pendingResolutionAction ? (
              <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase font-cinzel text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Confirm Action:{' '}
                      {pendingResolutionAction === 'verify_clear' ? 'Verify & Clear' : 'Flag for Correction'}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                    {formatPeso(selectedTx.amount)}
                  </span>
                </div>
                <p className="text-[11px] text-amber-800 dark:text-amber-200 break-words">
                  Audit Note:{' '}
                  <strong className="font-semibold">
                    {cashierNotes.trim() || 'Verified and confirmed against source records by Cashier'}
                  </strong>
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingResolutionAction(null)}
                    className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                  >
                    Back to Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolve(selectedTx.id, pendingResolutionAction)}
                    className={`px-4 py-1.5 rounded-xl text-white font-bold font-cinzel uppercase tracking-wider cursor-pointer shadow-sm ${
                      pendingResolutionAction === 'verify_clear'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    Confirm Resolution
                  </button>
                </div>
              </div>
            ) : (
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-700">
              <button
                type="button"
                onClick={() => handleToggleEnvelope(selectedTx.id, selectedTx.envelope_verified)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <FileCheck className="w-4 h-4 text-emerald-600" />
                {selectedTx.envelope_verified === 1 || selectedTx.anomaly_status === 'Verified_Cleared' ? 'Mark Envelope Unchecked' : 'Verify in Envelope'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingResolutionAction('mark_correction')}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40 font-semibold transition cursor-pointer"
                >
                  Flag for Correction
                </button>
                <button
                  type="button"
                  title="Verify and clear this transaction"
                  onClick={() => setPendingResolutionAction('verify_clear')}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition font-cinzel uppercase tracking-wider cursor-pointer shadow-sm flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{selectedTx.anomaly_status === 'Verified_Cleared' ? 'Re-Verify & Save' : 'Verify & Clear'}</span>
                </button>
              </div>
            </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
