import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users, Search, CreditCard, ChevronRight,
  AlertCircle, AlertTriangle, FileText, ArrowUpRight,
  Receipt, Archive
} from 'lucide-react';
import PesoSign from '../components/PesoSign';
import api from '../api';
import { useToast } from '../components/Toast';
import OfficialReceiptModal from '../components/OfficialReceiptModal';
import PaymentNoticeLetterModal from '../components/PaymentNoticeLetterModal';
import ConfirmModal from '../components/ConfirmModal';
import Modal from '../components/Modal';
import {
  DoubleVerifyField,
  PaymentDoubleCheckReview,
  findFirstMismatch,
  isAmountVerified,
} from '../components/DoubleVerifyInput';
import {
  GRADE_LEVELS,
  resolveSection,
  formatPeso,
  getGradeFeeBenchmarks,
} from '../utils/schoolData';

const GRADE_FILTERS = ['All', ...GRADE_LEVELS];

function suggestedFeeAmount(student, feeType) {
  const schedule = (student?.fee_schedules || []).find(
    (fs) => (fs.category_name || '').toLowerCase() === feeType.toLowerCase()
  );
  const balance = schedule ? Math.max(0, (schedule.total_due || 0) - (schedule.total_paid || 0)) : 0;
  if (!balance) return '0.00';
  const benchmark = getGradeFeeBenchmarks(student.grade_level).find(
    (fee) => fee.category_name.toLowerCase() === feeType.toLowerCase()
  );
  const monthly = benchmark?.monthly || 0;
  return (monthly && balance >= monthly ? monthly : balance).toFixed(2);
}

export default function Collections() {
  const navigate = useNavigate();
  const addToast = useToast();

  const isAdmin = (() => {
    try {
      return (JSON.parse(localStorage.getItem('cca_cf_user') || '{}')?.role || '').toLowerCase() === 'admin';
    } catch {
      return false;
    }
  })();

  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedGrade, setSelectedGrade] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [showQuickPayModal, setShowQuickPayModal] = useState(false);
  const [selectedStudentForPay, setSelectedStudentForPay] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [noticeLetterData, setNoticeLetterData] = useState(null);
  const [archivingId, setArchivingId] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);

  const [payOrNumber, setPayOrNumber] = useState('');
  const [confirmPayOrNumber, setConfirmPayOrNumber] = useState('');
  const [payFeeType, setPayFeeType] = useState('Tuition Fee');
  const [payAmount, setPayAmount] = useState('0.00');
  const [confirmPayAmount, setConfirmPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [confirmPayRef, setConfirmPayRef] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [reviewQuickPay, setReviewQuickPay] = useState(false);
  const [recordingPay, setRecordingPay] = useState(false);

  useEffect(() => {
    fetchData();
  }, [selectedGrade, searchQuery, statusFilter]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const params = {};
      if (selectedGrade !== 'All') params.grade_level = selectedGrade;
      if (searchQuery.trim()) params.q = searchQuery.trim();
      if (statusFilter !== 'All') params.status = statusFilter;

      const stuRes = await api.get('/students/', { params });
      setStudents(stuRes.data);
    } catch {
      addToast('Failed to load collections data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleArchiveStudent = (student) => {
    setArchiveTarget(student);
  };

  const confirmArchiveStudent = async () => {
    const student = archiveTarget;
    if (!student) return;
    setArchivingId(student.id);
    try {
      await api.post(`/students/${student.id}/archive`);
      addToast(`${student.full_name} archived successfully`, 'success');
      setArchiveTarget(null);
      await fetchData();
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to archive student', 'error');
    } finally {
      setArchivingId(null);
    }
  };

  const openQuickPay = (student) => {
    setSelectedStudentForPay(student);
    setPayOrNumber('');
    setConfirmPayOrNumber('');
    setPayFeeType('Tuition Fee');
    setPayAmount(suggestedFeeAmount(student, 'Tuition Fee'));
    setConfirmPayAmount('');
    setPayMethod('Cash');
    setPayRemarks('');
    setPayRef('');
    setConfirmPayRef('');
    setReviewQuickPay(false);
    setShowQuickPayModal(true);
  };

  const handleReviewQuickPayment = (e) => {
    e.preventDefault();
    const cleanOr = payOrNumber.trim();
    if (!cleanOr) {
      addToast('Please enter the Official Receipt (OR) Number from the physical receipt.', 'error');
      return;
    }
    const orMismatch = findFirstMismatch(cleanOr, confirmPayOrNumber);
    if (!confirmPayOrNumber.trim() || orMismatch) {
      addToast(
        orMismatch
          ? `OR Number mismatch — ${orMismatch.reason}`
          : 'Please re-enter the Official Receipt (OR) Number to confirm no typos.',
        'error'
      );
      return;
    }
    const amountVal = parseFloat(payAmount);
    if (!amountVal || amountVal <= 0) {
      addToast('Please enter a valid amount', 'error');
      return;
    }
    if (!isAmountVerified(payAmount, confirmPayAmount)) {
      addToast('Entered Amount and Confirm Amount do not match. Check every digit.', 'error');
      return;
    }
    if (payRef.trim()) {
      const refMismatch = findFirstMismatch(payRef, confirmPayRef);
      if (!confirmPayRef.trim() || refMismatch) {
        addToast(
          refMismatch
            ? `Reference # mismatch — ${refMismatch.reason}`
            : 'Please re-enter the Reference / Check # to verify exact spelling.',
          'error'
        );
        return;
      }
    }
    setReviewQuickPay(true);
  };

  const submitQuickPayment = async () => {
    const cleanOr = payOrNumber.trim();
    const amountVal = parseFloat(payAmount);

    setRecordingPay(true);
    try {
      const res = await api.post(`/students/${selectedStudentForPay.id}/payments`, {
        or_number: cleanOr,
        fee_type: payFeeType,
        amount: amountVal,
        payment_method: payMethod,
        reference_number: payRef.trim() || null,
        description: `Payment for ${payFeeType} - ${selectedStudentForPay.full_name}`,
        remarks: payRemarks || null,
        envelope_verified: 1
      });

      if (res.data.anomaly && res.data.anomaly.status === 'Flagged') {
        addToast(
          `⚠️ Anomaly Flagged: ${res.data.anomaly.level} Risk (Score: ${res.data.anomaly.score}). Logged in ML Anomaly Ledger!`,
          'warning'
        );
      } else {
        addToast(res.data.message || 'Payment recorded successfully!', 'success');
      }
      setShowQuickPayModal(false);
      setReviewQuickPay(false);

      if (res.data.receipt) {
        setSelectedReceipt(res.data.receipt);
      }

      fetchData();
    } catch (err) {
      const msg = err.response?.data?.detail || 'Failed to record payment';
      addToast(msg, 'error');
    } finally {
      setRecordingPay(false);
    }
  };

  const openNoticeLetter = async (studentId) => {
    try {
      const res = await api.get(`/students/${studentId}/notice-letter`);
      setNoticeLetterData(res.data);
    } catch {
      addToast('Failed to generate notice letter', 'error');
    }
  };

  const totalDueAll = students.reduce((sum, s) => sum + (s.total_due || 0), 0);
  const totalPaidAll = students.reduce((sum, s) => sum + (s.total_paid || 0), 0);
  const totalOutstandingAll = students.reduce((sum, s) => sum + (s.outstanding_balance || 0), 0);
  const payBenchmarks = getGradeFeeBenchmarks(selectedStudentForPay?.grade_level);
  const benchmarkFor = (name) => payBenchmarks.find((fee) => fee.category_name === name) || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-1">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-cinzel tracking-tight uppercase">
              Collections &amp; Student Profiles
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-cinzel">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              ML Ledger Shield Active
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Total Students</p>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1 font-mono truncate">
              {students.length}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {selectedGrade === 'All' ? 'Across all grade levels' : `Enrolled in ${selectedGrade}`}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-950/40 text-brand-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Total Assessment</p>
            <h3 className="text-xl font-black text-slate-900 dark:text-white mt-1 font-mono truncate">
              {formatPeso(totalDueAll)}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">Assessed for SY 2026-2027</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <PesoSign className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 font-cinzel">Total Collected</p>
            <h3 className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1 font-mono truncate">
              {formatPeso(totalPaidAll)}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {totalDueAll > 0 ? `${Math.round((totalPaidAll / totalDueAll) * 100)}% overall collection` : '0%'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold text-rose-500 dark:text-rose-400 font-cinzel">Outstanding Due</p>
            <h3 className="text-xl font-black text-rose-600 dark:text-rose-400 mt-1 font-mono truncate">
              {formatPeso(totalOutstandingAll)}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">Unpaid tuition &amp; fees</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 font-cinzel">
            Grade Level:
          </span>
          {GRADE_FILTERS.map((g) => {
            const isSelected = selectedGrade === g;
            return (
              <button
                key={g}
                onClick={() => setSelectedGrade(g)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition font-cinzel uppercase tracking-wider cursor-pointer ${
                  isSelected
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                }`}
              >
                {g}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student name, LRN, or parent..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 self-stretch sm:self-auto justify-start sm:justify-end">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-cinzel">
            Status:
          </span>
          {['All', 'Fully Paid', 'Partial', 'Unpaid'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                statusFilter === st
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700/60'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md overflow-hidden">
        <div className="hidden md:block">
          <table className="w-full text-xs table-fixed"><caption className="sr-only">income records table 1</caption>
            <thead>
              <tr className="bg-slate-50/90 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-slate-500 text-[10px] uppercase font-cinzel font-bold">
                <th scope="col" className="text-left py-3.5 px-3 w-[18%]">Student &amp; Grade</th>
                <th scope="col" className="text-left py-3.5 px-2.5 w-[12%]">Student LRN</th>
                <th scope="col" className="text-left py-3.5 px-2.5 w-[13%]">Parent / Guardian</th>
                <th scope="col" className="text-right py-3.5 px-2.5 w-[13%]">Paid / Assessed</th>
                <th scope="col" className="text-right py-3.5 px-2.5 w-[10%]">Balance</th>
                <th scope="col" className="text-center py-3.5 px-2 w-[10%]">Status</th>
                <th scope="col" className="text-right py-3.5 px-3 w-[24%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
                      <p className="text-xs text-slate-400 font-cinzel">Loading students...</p>
                    </div>
                  </td>
                </tr>
              ) : students.length > 0 ? (
                students.map((s) => (
                  <tr
                    key={s.id}
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-700/30 transition group cursor-pointer"
                    onClick={() => navigate(`/collections/${s.id}`)}
                  >
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-brand-50 dark:bg-slate-900 border border-brand-200 dark:border-slate-700 flex items-center justify-center font-cinzel font-bold text-brand-700 dark:text-brand-300 text-xs shrink-0">
                          {s.full_name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white uppercase font-sans truncate">
                            {s.full_name}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {s.grade_level} • {resolveSection(s.grade_level, s.section)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2.5 font-mono font-bold text-slate-700 dark:text-slate-300 truncate">
                      {s.student_id}
                    </td>
                    <td className="py-3 px-2.5 min-w-0">
                      <p className="font-medium text-slate-700 dark:text-slate-300 truncate">{s.parent_name || 'N/A'}</p>
                      <p className="text-[10px] text-slate-400 font-mono truncate">{s.parent_contact || ''}</p>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono">
                      <p className="font-bold text-emerald-600 dark:text-emerald-400">{formatPeso(s.total_paid)}</p>
                      <p className="text-[10px] text-slate-400">/ {formatPeso(s.total_due)}</p>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-black text-rose-600 dark:text-rose-400">
                      {formatPeso(s.outstanding_balance)}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase font-cinzel border ${
                          s.payment_status === 'Fully Paid'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                            : s.payment_status === 'Partial'
                            ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800'
                            : 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800'
                        }`}
                      >
                        {s.payment_status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right align-middle" onClick={(e) => e.stopPropagation()}>
                      <div className="row-actions flex flex-wrap items-center justify-end gap-1.5">
                        {!isAdmin && (
                          <button
                            onClick={() => openQuickPay(s)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold font-cinzel uppercase tracking-wider text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60 cursor-pointer"
                            title="Record payment for this student"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Pay</span>
                          </button>
                        )}
                        {s.outstanding_balance > 0 && (
                          <button
                            onClick={() => openNoticeLetter(s.id)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-bold font-cinzel uppercase tracking-wider text-slate-700 transition hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600 cursor-pointer"
                            title="Generate payment notice letter"
                            aria-label={`Generate payment notice for ${s.full_name}`}
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span>Notice</span>
                          </button>
                        )}
                        {!isAdmin && (
                          <button
                            onClick={() => handleArchiveStudent(s)}
                            disabled={archivingId === s.id}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[10px] font-bold font-cinzel uppercase tracking-wider text-rose-700 transition hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/60 cursor-pointer disabled:opacity-50"
                            title="Archive student (records are preserved)"
                            aria-label={`Archive ${s.full_name}`}
                          >
                            <Archive className="w-3.5 h-3.5 shrink-0" />
                            <span>Archive</span>
                          </button>
                        )}
                        <button
                          onClick={() => navigate(`/collections/${s.id}`)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-700 cursor-pointer"
                          title="View student profile"
                          aria-label={`View profile for ${s.full_name}`}
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No students match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-700/60">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400 font-cinzel">Loading students...</div>
          ) : students.length > 0 ? (
            students.map((s) => (
              <div
                key={`mob-${s.id}`}
                onClick={() => navigate(`/collections/${s.id}`)}
                className="p-4 space-y-2.5 active:bg-slate-50 dark:active:bg-slate-700/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 dark:text-white uppercase truncate">{s.full_name}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {s.student_id} • {s.grade_level} ({resolveSection(s.grade_level, s.section)})
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase font-cinzel border shrink-0 ${
                      s.payment_status === 'Fully Paid'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : s.payment_status === 'Partial'
                        ? 'bg-amber-50 text-amber-700 border-amber-300'
                        : 'bg-rose-50 text-rose-700 border-rose-300'
                    }`}
                  >
                    {s.payment_status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <div>
                    <span className="text-slate-400">Balance: </span>
                    <span className="font-mono font-black text-rose-600 dark:text-rose-400">
                      {formatPeso(s.outstanding_balance)}
                    </span>
                  </div>
                  <div className="row-actions flex flex-wrap items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => openQuickPay(s)}
                      className="inline-flex min-h-9 items-center rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold uppercase font-cinzel text-white cursor-pointer"
                    >
                      Record Pay
                    </button>
                    {s.outstanding_balance > 0 && (
                      <button
                        onClick={() => openNoticeLetter(s.id)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-[10px] font-bold uppercase font-cinzel text-slate-700 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span>Notice</span>
                      </button>
                    )}
                    <button
                      onClick={() => handleArchiveStudent(s)}
                      disabled={archivingId === s.id}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-bold uppercase font-cinzel text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer disabled:opacity-50"
                    >
                      <Archive className="w-3.5 h-3.5 shrink-0" />
                      <span>Archive</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="py-10 text-center text-xs text-slate-400">No students match the current filters.</div>
          )}
        </div>
      </div>

      {showQuickPayModal && selectedStudentForPay && (
        <Modal
          isOpen={showQuickPayModal}
          onClose={() => {
            setShowQuickPayModal(false);
            setReviewQuickPay(false);
          }}
          title="Quick Record Payment"
          maxWidth="max-w-lg"
        >
          <p className="text-xs text-slate-400 -mt-2 mb-5">
            Student: <span className="font-bold text-brand-600 dark:text-brand-300">{selectedStudentForPay.full_name}</span> ({selectedStudentForPay.grade_level})
          </p>
          {reviewQuickPay ? (
            <PaymentDoubleCheckReview
              studentName={selectedStudentForPay.full_name}
              gradeLevel={selectedStudentForPay.grade_level}
              orNumber={payOrNumber.trim()}
              feeType={payFeeType}
              amount={payAmount}
              paymentMethod={payMethod}
              referenceNumber={payRef}
              remarks={payRemarks}
              submitting={recordingPay}
              submitLabel="Confirm & Save Payment"
              onBack={() => setReviewQuickPay(false)}
              onConfirm={submitQuickPayment}
            />
          ) : (
          <form onSubmit={handleReviewQuickPayment} className="space-y-4">
              <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-widest block mb-1.5 font-cinzel flex items-center gap-1.5" htmlFor="physical-official-receipt-or-number">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Physical Official Receipt (OR) Number <span className="text-rose-500 dark:text-rose-400">*</span></span>
                  </label>
                  <input id="physical-official-receipt-or-number"
                    type="text"
                    required
                    value={payOrNumber}
                    onChange={(e) => setPayOrNumber(e.target.value)}
                    placeholder="Enter OR # from physical receipt (e.g. OR-2026-00412)"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-xl text-sm font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <DoubleVerifyField
                  id="confirm-quick-or-number"
                  name="confirm_or_number"
                  label="Re-enter OR Number (Double Verification)"
                  expectedValue={payOrNumber}
                  confirmValue={confirmPayOrNumber}
                  onChange={setConfirmPayOrNumber}
                  placeholder="Type exact OR # again"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block font-cinzel" htmlFor="pay-fee-type">
                    Fee Category
                  </label>
                  {(() => {
                    const sched = selectedStudentForPay?.fee_schedules?.find(
                      (fs) => (fs.category_name || '').toLowerCase() === (payFeeType || '').toLowerCase()
                    );
                    if (!sched) return null;
                    const bal = Math.max(0, (sched.total_due || 0) - (sched.total_paid || 0));
                    return (
                      <span
                        className={`text-[11px] font-bold font-mono px-2 py-0.5 rounded-md ${
                          bal === 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                        }`}
                      >
                        Remaining: {formatPeso(bal)}
                      </span>
                    );
                  })()}
                </div>
                <select id="pay-fee-type"
                  value={payFeeType}
                  onChange={(e) => {
                    const newType = e.target.value;
                    setPayFeeType(newType);
                    setPayAmount(suggestedFeeAmount(selectedStudentForPay, newType));
                    setConfirmPayAmount('');
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-800 dark:text-white outline-none"
                >
                  <option value="Tuition Fee">Tuition Fee (Monthly ₱{(benchmarkFor('Tuition Fee').monthly || 0).toLocaleString()} / Annual ₱{(benchmarkFor('Tuition Fee').total_due || 0).toLocaleString()})</option>
                  <option value="Registration Fee">Registration Fee (Annual ₱{(benchmarkFor('Registration Fee').total_due || 0).toLocaleString()})</option>
                  <option value="Books">Books &amp; Materials (₱{(benchmarkFor('Books').total_due || 0).toLocaleString()})</option>
                  <option value="Energy Fee">Energy Fee (Monthly ₱{(benchmarkFor('Energy Fee').monthly || 0).toLocaleString()} / Annual ₱{(benchmarkFor('Energy Fee').total_due || 0).toLocaleString()})</option>
                  <option value="Other Fees">Other Fees (Tours, Swimming, Activities)</option>
                </select>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel" htmlFor="pay-amount">
                    Amount to Collect (₱)
                  </label>
                  <input id="pay-amount"
                    type="number"
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-lg font-mono font-bold text-slate-800 dark:text-white outline-none"
                  />
                </div>
                <DoubleVerifyField
                  id="confirm-quick-pay-amount"
                  name="confirm_amount"
                  label="Re-enter Amount (₱) (Double Verification)"
                  type="number"
                  step="0.01"
                  numeric
                  expectedValue={payAmount}
                  confirmValue={confirmPayAmount}
                  onChange={setConfirmPayAmount}
                  placeholder="Re-enter exact peso amount"
                  required
                />

                {(() => {
                  const sched = selectedStudentForPay?.fee_schedules?.find(
                    (fs) => (fs.category_name || '').toLowerCase() === (payFeeType || '').toLowerCase()
                  );
                  if (!sched) return null;
                  const bal = Math.max(0, (sched.total_due || 0) - (sched.total_paid || 0));
                  const amt = parseFloat(payAmount) || 0;

                  if (bal === 0 && amt > 0) {
                    return (
                      <div className="mt-2.5 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold font-cinzel text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>ML Alert: Account Already Fully Paid</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Student has <strong>₱0.00</strong> outstanding balance for <strong>{payFeeType}</strong>. Recording payment of{' '}
                          <strong>{formatPeso(amt)}</strong> will be flagged as an invalid excess collection anomaly.
                        </p>
                      </div>
                    );
                  }

                  if (bal > 0 && amt > bal) {
                    const overpay = amt - bal;
                    const pct = ((overpay / bal) * 100).toFixed(1);
                    return (
                      <div className="mt-2.5 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold font-cinzel text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>ML Alert: Critical Overpayment Detected</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Entered amount of <strong>{formatPeso(amt)}</strong> exceeds student&apos;s remaining balance of{' '}
                          <strong>{formatPeso(bal)}</strong> by <strong>{formatPeso(overpay)}</strong> (+{pct}%).
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel" htmlFor="payment-method">
                    Payment Method
                  </label>
                  <select id="payment-method"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-800 dark:text-white outline-none"
                  >
                    <option value="Cash">Cash (Window / Brown Envelope)</option>
                    <option value="Check">Check</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel" htmlFor="ref-check">
                    Ref # / Check #
                  </label>
                  <input id="ref-check"
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Optional ref"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white outline-none"
                  />
                </div>
              </div>

              {payRef.trim() && (
                <DoubleVerifyField
                  id="confirm-quick-ref-number"
                  name="confirm_ref_number"
                  label="Re-enter Reference / Check # (Double Verification)"
                  expectedValue={payRef}
                  confirmValue={confirmPayRef}
                  onChange={setConfirmPayRef}
                  placeholder="Type exact Ref / Check # again"
                  required
                />
              )}

              <div className="pt-3 flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowQuickPayModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recordingPay}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-sm cursor-pointer disabled:opacity-50"
                >
                  Review &amp; Double-Check Entry
                </button>
              </div>
          </form>
          )}
        </Modal>
      )}

      {selectedReceipt && (
        <OfficialReceiptModal
          receipt={selectedReceipt}
          onClose={() => setSelectedReceipt(null)}
        />
      )}

      {noticeLetterData && (
        <PaymentNoticeLetterModal
          letterData={noticeLetterData}
          onClose={() => setNoticeLetterData(null)}
        />
      )}

      <ConfirmModal
        isOpen={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={confirmArchiveStudent}
        title="Archive Student"
        message={
          archiveTarget
            ? `Archive ${archiveTarget.full_name}? They will be hidden from active collections, but their balance, fee schedules, and receipts will be kept.`
            : ''
        }
        confirmLabel="Archive Student"
        tone="archive"
        Icon={Archive}
        busy={Boolean(archiveTarget) && archivingId === archiveTarget.id}
      />
    </div>
  );
}
