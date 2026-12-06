import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, CreditCard, FileText, Printer, CheckCircle2,
  AlertCircle, AlertTriangle, User, Phone, Mail,
  GraduationCap, BookOpen, Zap, Sparkles, Plus, Eye, Receipt,
  Bot, BrainCircuit, Target, ArrowRight, ShieldCheck, Clock, Archive, RotateCcw
} from 'lucide-react';
import api from '../api';
import { useToast } from '../components/Toast';
import OfficialReceiptModal from '../components/OfficialReceiptModal';
import PaymentNoticeLetterModal from '../components/PaymentNoticeLetterModal';
import ConfirmModal from '../components/ConfirmModal';
import YearlyRecordModal from '../components/YearlyRecordModal';
import Modal from '../components/Modal';
import {
  DoubleVerifyField,
  PaymentDoubleCheckReview,
  findFirstMismatch,
  isAmountVerified,
} from '../components/DoubleVerifyInput';
import { formatPeso, formatPHDateTime, resolveSection, getGradeFeeBenchmarks } from '../utils/schoolData';

const CATEGORY_ICONS = {
  'Tuition Fee': GraduationCap,
  'Registration Fee': FileText,
  'Books': BookOpen,
  'Energy Fee': Zap,
  'Other Fees': Sparkles,
};

const CATEGORY_COLORS = {
  'Tuition Fee': 'border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400',
  'Registration Fee': 'border-brand-500/30 bg-brand-50/50 dark:bg-brand-950/20 text-brand-700 dark:text-brand-300',
  'Books': 'border-purple-500/30 bg-purple-50/50 dark:bg-purple-950/20 text-purple-700 dark:text-purple-400',
  'Energy Fee': 'border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400',
  'Other Fees': 'border-brand-500/30 bg-brand-50/50 dark:bg-brand-950/20 text-brand-700 dark:text-brand-300',
};

export default function StudentProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const addToast = useToast();

  const isAdmin = (() => {
    try {
      return (JSON.parse(localStorage.getItem('cca_cf_user') || '{}')?.role || '').toLowerCase() === 'admin';
    } catch {
      return false;
    }
  })();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [noticeLetterData, setNoticeLetterData] = useState(null);
  const [yearlyRecordData, setYearlyRecordData] = useState(null);

  const [orNumber, setOrNumber] = useState('');
  const [confirmOrNumber, setConfirmOrNumber] = useState('');
  const [feeType, setFeeType] = useState('Tuition Fee');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [confirmPaymentAmount, setConfirmPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [refNumber, setRefNumber] = useState('');
  const [confirmRefNumber, setConfirmRefNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reviewPayment, setReviewPayment] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);

  useEffect(() => {
    fetchStudentProfile();
  }, [id]);

  const fetchStudentProfile = async () => {
    setLoading(true);
    try {
      const res = await api.get(`/students/${id}`);
      setStudent(res.data);
    } catch (err) {
      addToast('Failed to load student profile', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleArchiveToggle = () => {
    setArchiveTarget(student);
  };

  const confirmArchiveToggle = async () => {
    const target = archiveTarget;
    if (!target) return;
    const restoring = Boolean(target.is_archived);

    setArchiving(true);
    try {
      await api.post(`/students/${id}/${restoring ? 'unarchive' : 'archive'}`);
      addToast(
        restoring ? `${target.full_name} restored successfully` : `${target.full_name} archived successfully`,
        'success'
      );
      setArchiveTarget(null);
      if (restoring) {
        await fetchStudentProfile();
      } else {
        navigate('/income');
      }
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to update archive status', 'error');
    } finally {
      setArchiving(false);
    }
  };

  const openPaymentModalForCategory = (catName, remainingBal) => {
    setOrNumber('');
    setConfirmOrNumber('');
    setFeeType(catName);
    if (catName === 'Tuition Fee') {
      setPaymentAmount('1906.00');
    } else if (catName === 'Energy Fee') {
      setPaymentAmount('300.00');
    } else {
      setPaymentAmount(remainingBal > 0 ? remainingBal.toFixed(2) : '');
    }
    setConfirmPaymentAmount('');
    setRemarks('');
    setRefNumber('');
    setConfirmRefNumber('');
    setReviewPayment(false);
    setShowPaymentModal(true);
  };

  const handleApplyAiRecommendation = (nextAction) => {
    if (!nextAction) return;
    openPaymentModalForCategory(nextAction.fee_type, nextAction.amount);
    setPaymentAmount(Number(nextAction.amount).toFixed(2));
    setRemarks(`AI Decision: ${student?.ai_payment_plan?.autonomous_decision?.strategy_title || 'Optimized Settlement'}`);
  };




  const handleReviewPayment = (e) => {
    e.preventDefault();
    const cleanOr = orNumber.trim();
    if (!cleanOr) {
      addToast('Please enter the Official Receipt (OR) Number from the physical receipt', 'error');
      return;
    }
    const orMismatch = findFirstMismatch(cleanOr, confirmOrNumber);
    if (!confirmOrNumber.trim() || orMismatch) {
      addToast(
        orMismatch
          ? `OR Number mismatch — ${orMismatch.reason}`
          : 'Please re-enter the Official Receipt (OR) Number to confirm no typos.',
        'error'
      );
      return;
    }
    const amountVal = parseFloat(paymentAmount);
    if (!amountVal || amountVal <= 0) {
      addToast('Please enter a valid payment amount', 'error');
      return;
    }
    if (!isAmountVerified(paymentAmount, confirmPaymentAmount)) {
      addToast('Entered Amount and Confirm Amount do not match. Check every digit.', 'error');
      return;
    }
    if (refNumber.trim()) {
      const refMismatch = findFirstMismatch(refNumber, confirmRefNumber);
      if (!confirmRefNumber.trim() || refMismatch) {
        addToast(
          refMismatch
            ? `Reference # mismatch — ${refMismatch.reason}`
            : 'Please re-enter the Reference / Check # to verify exact spelling.',
          'error'
        );
        return;
      }
    }
    setReviewPayment(true);
  };

  const submitPayment = async () => {
    const cleanOr = orNumber.trim();
    const amountVal = parseFloat(paymentAmount);

    setSubmitting(true);
    try {
      const res = await api.post(`/students/${id}/payments`, {
        or_number: cleanOr,
        fee_type: feeType,
        amount: amountVal,
        payment_method: paymentMethod,
        reference_number: refNumber.trim() || null,
        description: `Payment for ${feeType} - ${student.full_name}`,
        remarks: remarks || null,
        envelope_verified: 1
      });

      if (res.data.anomaly && res.data.anomaly.status === 'Flagged') {
        addToast(`⚠️ Anomaly Flagged: ${res.data.anomaly.level} Risk (Score: ${res.data.anomaly.score}). Saved to ML Anomaly Ledger!`, 'warning');
      } else {
        addToast(res.data.message || 'Payment recorded successfully!', 'success');
      }
      setShowPaymentModal(false);
      setReviewPayment(false);

      if (res.data.receipt) {
        setSelectedReceipt(res.data.receipt);
      }

      fetchStudentProfile();
    } catch (err) {
      const msg = err.response?.data?.detail || 'Failed to record payment';
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenNoticeLetter = async () => {
    try {
      const res = await api.get(`/students/${id}/notice-letter`);
      setNoticeLetterData(res.data);
    } catch (err) {
      addToast('Failed to generate notice letter', 'error');
    }
  };

  const handleOpenYearlyRecord = async () => {
    try {
      const res = await api.get(`/students/${id}/yearly-record`);
      setYearlyRecordData(res.data);
    } catch (err) {
      addToast('Failed to generate end-of-year record', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-brand-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold text-slate-400 font-cinzel">Loading Student Profile...</p>
        </div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 text-center border border-slate-200 dark:border-slate-700">
        <AlertCircle className="w-10 h-10 text-rose-500 dark:text-rose-400 mx-auto mb-2" />
        <h3 className="text-base font-bold text-slate-800 dark:text-white font-cinzel">Student Not Found</h3>
        <p className="text-xs text-slate-400 mt-1">The requested student profile could not be located.</p>
        <button
          onClick={() => navigate('/income')}
          className="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-semibold transition"
        >
          Return to Collections
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => navigate(student.is_archived ? '/archive' : '/income')}
            className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition shadow-sm shrink-0"
            title="Back to Collections"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-white font-cinzel tracking-tight uppercase truncate">
                {student.full_name}
              </h2>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase font-cinzel border shrink-0 ${
                student.payment_status === 'Fully Paid'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                  : student.payment_status === 'Partial'
                  ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800'
                  : 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800'
              }`}>
                {student.payment_status}
              </span>
              {Boolean(student.is_archived) && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase font-cinzel border bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-600 shrink-0">
                  Archived
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
              LRN: {student.student_id} • Grade: {student.grade_level} - {resolveSection(student.grade_level, student.section)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isAdmin && !student.is_archived && (
            <button
              onClick={() => openPaymentModalForCategory('Tuition Fee', 0)}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-sm flex items-center gap-2 transition cursor-pointer"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>Record Payment</span>
            </button>
          )}
          <button
            onClick={handleOpenNoticeLetter}
            className="px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition shadow-sm cursor-pointer"
            title="Generate official payment notice letter for parents"
          >
            <FileText className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
            <span>Notice Letter</span>
          </button>
          {!isAdmin && (
            <button
              onClick={handleArchiveToggle}
              disabled={archiving}
              className={`px-3.5 py-2.5 border rounded-xl text-xs font-semibold flex items-center gap-1.5 transition shadow-sm cursor-pointer disabled:opacity-50 ${
                student.is_archived
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60'
              }`}
              title={student.is_archived ? 'Restore student to active collections' : 'Archive student (records are preserved)'}
            >
              {student.is_archived
                ? <RotateCcw className="w-4 h-4 text-emerald-600 shrink-0" />
                : <Archive className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />}
              <span>{student.is_archived ? 'Restore Student' : 'Archive Student'}</span>
            </button>
          )}
          <button
            onClick={handleOpenYearlyRecord}
            className="px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition shadow-sm cursor-pointer"
            title="Print end of school year payment transcript and receipts"
          >
            <Printer className="w-4 h-4 text-brand-500 shrink-0" />
            <span>End-of-Year Record</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
            <div className="w-12 h-12 rounded-2xl bg-brand-50 dark:bg-slate-900 border border-brand-200 dark:border-slate-700 flex items-center justify-center font-cinzel font-black text-brand-600 dark:text-brand-300 text-lg">
              {student.full_name.charAt(0)}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-white uppercase font-cinzel">
                Student Profile Information
              </h3>
              <p className="text-[11px] text-slate-400">School Year {student.school_year}</p>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Parent / Guardian:</span>
              <span className="font-bold text-slate-800 dark:text-white">{student.parent_name || 'N/A'}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> Contact Number:</span>
              <span className="font-mono">{student.parent_contact || 'N/A'}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> Email Address:</span>
              <span>{student.parent_email || 'N/A'}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5"><GraduationCap className="w-3.5 h-3.5" /> Section:</span>
              <span className="font-medium">{resolveSection(student.grade_level, student.section)}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-brand-900 dark:bg-slate-950 text-white rounded-3xl p-6 sm:p-8 shadow-sm border border-brand-800/40 relative overflow-hidden flex flex-col justify-between">
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-brand-200 font-cinzel font-bold">
                Student Financial Assessment Status
              </p>
              <h3 className="text-2xl sm:text-3xl font-black mt-1 font-mono">
                {formatPeso(student.outstanding_balance)}
              </h3>
              <p className="text-xs text-brand-100/70 mt-0.5">
                Total Remaining Balance for School Year {student.school_year}
              </p>
            </div>
            <div className="flex gap-4 sm:border-l sm:border-white/10 sm:pl-6 text-xs">
              <div>
                <p className="text-[10px] text-brand-200 uppercase font-cinzel font-bold">Total Assessment</p>
                <p className="text-base font-bold font-mono text-white mt-0.5">{formatPeso(student.total_due)}</p>
              </div>
              <div>
                <p className="text-[10px] text-emerald-300 uppercase font-cinzel font-bold">Total Paid</p>
                <p className="text-base font-bold font-mono text-emerald-400 mt-0.5">{formatPeso(student.total_paid)}</p>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-6 pt-4 border-t border-white/10">
            <div className="flex justify-between text-[11px] font-semibold text-brand-200 mb-1.5">
              <span>Collection Completion Progress</span>
              <span>
                {student.total_due > 0 ? `${Math.min(100, Math.round((student.total_paid / student.total_due) * 100))}%` : '0%'}
              </span>
            </div>
            <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 rounded-full transition-all duration-700"
                style={{
                  width: `${student.total_due > 0 ? Math.min(100, (student.total_paid / student.total_due) * 100) : 0}%`
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-800 dark:text-white font-cinzel uppercase">
              Fee Categories Assessment Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Official school fees: Tuition Fee, Registration Fee, Books, Energy Fee, and Other Fees
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {student.fee_schedules?.map((fs) => {
            const Icon = CATEGORY_ICONS[fs.category_name] || Sparkles;
            const cardColor = CATEGORY_COLORS[fs.category_name] || 'border-slate-200 bg-white text-slate-700';
            const isCleared = fs.remaining_balance <= 0 && fs.total_due > 0;
            const progress = fs.total_due > 0 ? Math.min(100, Math.round((fs.total_paid / fs.total_due) * 100)) : 0;

            return (
              <div
                key={fs.id}
                className={`rounded-2xl p-4 border transition-all hover:shadow-md flex flex-col justify-between ${cardColor}`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2 gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider font-cinzel truncate">
                      {fs.category_name}
                    </span>
                    <Icon className="w-4 h-4 opacity-80 shrink-0" />
                  </div>

                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mb-2">
                    {fs.sub_description || fs.category_name}
                  </p>

                  <div className="space-y-1 my-3">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">Total Due:</span>
                      <span className="font-mono font-semibold whitespace-nowrap">{formatPeso(fs.total_due)}</span>
                    </div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">Paid:</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {formatPeso(fs.total_paid)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] font-bold pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                      <span className="text-slate-600 dark:text-slate-300">Balance:</span>
                      <span className={`font-mono whitespace-nowrap ${fs.remaining_balance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'}`}>
                        {formatPeso(fs.remaining_balance)}
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mb-3">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>

                <button
                  onClick={() => openPaymentModalForCategory(fs.category_name, fs.remaining_balance)}
                  className="w-full py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-200 dark:border-slate-600 rounded-xl text-xs font-bold font-cinzel uppercase tracking-wider transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{isCleared ? 'Add Payment' : 'Pay Balance'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {student.ai_payment_plan && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-800 dark:text-white font-cinzel uppercase flex items-center gap-2">
                <BrainCircuit className="w-5 h-5 text-brand-500" />
                AI Payment Intelligence &amp; Autonomous Decisions
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Autonomous behavioral pattern learning, predictive settlement forecasting &amp; optimized installment schedule
              </p>
            </div>
            {student.ai_payment_plan.payment_behavior_score !== undefined && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-slate-400 uppercase font-cinzel">Behavior Score</span>
                <span className={`text-lg font-black font-mono px-2.5 py-0.5 rounded-xl border ${
                  student.ai_payment_plan.payment_behavior_score >= 80
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/40 dark:border-emerald-800'
                    : student.ai_payment_plan.payment_behavior_score >= 50
                    ? 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/40 dark:border-amber-800'
                    : 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/40 dark:border-rose-800'
                }`}>
                  {student.ai_payment_plan.payment_behavior_score}/100
                </span>
              </div>
            )}
          </div>

          <div className="bg-brand-900 dark:bg-slate-950 text-white rounded-3xl p-6 shadow-sm border border-brand-800/40 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-48 h-48 bg-brand-500/5 rounded-full -translate-y-1/2 translate-x-1/2 pointer-events-none" />
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck className="w-5 h-5 text-brand-300" />
                <span className="text-xs font-bold uppercase tracking-widest text-brand-300 font-cinzel">
                  {student.ai_payment_plan.autonomous_decision?.strategy_title || 'Autonomous Decision'}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-brand-50/95 font-medium">
                {student.ai_payment_plan.autonomous_decision?.verdict_narrative}
              </p>
              <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center gap-5 text-xs">
                <div className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-brand-300" />
                  <span className="text-brand-200">Risk Profile:</span>
                  <span className="font-bold text-white">{student.ai_payment_plan.autonomous_decision?.risk_level}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-brand-300" />
                  <span className="text-brand-200">Predicted Settlement:</span>
                  <span className="font-bold text-white font-mono">{student.ai_payment_plan.predicted_clearance_date || 'In Progress'}</span>
                </div>
                {student.ai_payment_plan.autonomous_decision?.payment_health_index !== undefined && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-brand-200">Health Index:</span>
                    <span className="font-bold text-white font-mono">{student.ai_payment_plan.autonomous_decision.payment_health_index}%</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {student.ai_payment_plan.ai_insight && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-2.5">
                    <Bot className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest font-cinzel">
                      Pattern Intelligence Narrative
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    &ldquo;{student.ai_payment_plan.ai_insight}&rdquo;
                  </p>
                </div>
              </div>
            )}

            {student.ai_payment_plan.learned_cluster && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <BrainCircuit className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest font-cinzel">
                        Learned Behavioral Pattern
                      </span>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                      {student.ai_payment_plan.learned_cluster.confidence_pct}% Match
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-800 dark:text-white">
                    {student.ai_payment_plan.learned_cluster.name}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {student.ai_payment_plan.learned_cluster.description}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 pt-2.5 mt-3 border-t border-slate-100 dark:border-slate-700">
                  <span>Profile: <strong className="text-slate-700 dark:text-slate-200">{student.ai_payment_plan.learned_cluster.tag}</strong></span>
                  <span>Channel: <strong className="text-slate-700 dark:text-slate-200">{student.ai_payment_plan.learned_cluster.preferred_channel}</strong></span>
                </div>
              </div>
            )}
          </div>

          {student.ai_payment_plan.pattern_details && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Avg Payment', value: formatPeso(student.ai_payment_plan.pattern_details.avg_payment_amount), color: 'text-emerald-600 dark:text-emerald-400' },
                { label: 'Avg Interval', value: `${student.ai_payment_plan.pattern_details.avg_interval_days} days`, color: 'text-brand-600 dark:text-brand-300' },
                { label: 'Regularity', value: `${student.ai_payment_plan.pattern_details.payment_consistency_pct}%`, color: 'text-brand-700 dark:text-brand-300' },
                { label: 'Main Channel', value: student.ai_payment_plan.pattern_details.most_common_method, color: 'text-amber-600 dark:text-amber-400' },
                { label: 'Completed Payments', value: student.ai_payment_plan.pattern_details.total_payments_made, color: 'text-slate-700 dark:text-slate-300' },
              ].map((item) => (
                <div key={item.label} className="bg-white dark:bg-slate-800 rounded-xl p-3 border border-slate-200/80 dark:border-slate-700/80 text-center">
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-cinzel">{item.label}</p>
                  <p className={`text-sm font-bold font-mono mt-1 ${item.color}`}>{item.value}</p>
                </div>
              ))}
            </div>
          )}

          {student.ai_payment_plan.settlement_steps?.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
              <h4 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest font-cinzel mb-3.5 flex items-center gap-2">
                <Target className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                AI-Optimized Step-by-Step Settlement Timeline
              </h4>
              <div className="space-y-2.5">
                {student.ai_payment_plan.settlement_steps.map((step) => (
                  <div
                    key={step.step}
                    className={`flex items-start gap-3.5 p-3.5 rounded-xl border transition ${
                      step.is_immediate
                        ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20'
                        : 'border-slate-200/80 bg-slate-50/50 dark:border-slate-700/80 dark:bg-slate-900/30'
                    }`}
                  >
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      step.is_immediate
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {step.step}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-0.5">
                        <span className="text-xs font-bold text-slate-800 dark:text-white">{step.category}</span>
                        <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">
                          {formatPeso(step.amount)}
                        </span>
                        {step.is_immediate && (
                          <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300 font-cinzel">
                            RECOMMENDED NOW
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{step.rationale}</p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-300 mt-0.5 font-medium">Timeline: {step.timeline}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {student.ai_payment_plan.dynamic_recommendation && (
            <div className="bg-slate-50 dark:bg-slate-800/90 rounded-2xl p-4 border border-slate-200 dark:border-slate-700">
              <div className="flex items-start gap-3">
                <Bot className="w-5 h-5 text-brand-600 dark:text-brand-300 mt-0.5 shrink-0" />
                <div>
                  <span className="text-[10px] font-bold text-brand-700 dark:text-brand-300 uppercase tracking-widest font-cinzel">
                    Autonomous System Recommendation
                  </span>
                  <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 mt-1 font-medium">
                    {student.ai_payment_plan.dynamic_recommendation}
                  </p>
                </div>
              </div>
            </div>
          )}

          {!isAdmin && student.ai_payment_plan.next_best_action && (
            <button
              onClick={() => handleApplyAiRecommendation(student.ai_payment_plan.next_best_action)}
              className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs sm:text-sm font-bold uppercase tracking-wider font-cinzel shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <BrainCircuit className="w-5 h-5" />
              <span>{student.ai_payment_plan.next_best_action.button_label}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700/80 shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div>
            <h3 className="text-base font-bold text-slate-800 dark:text-white font-cinzel uppercase">
              Student Payment Records &amp; Digital Receipts
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All official receipts recorded against physical OR numbers and preserved in the student&apos;s profile
            </p>
          </div>
          <button
            onClick={() => openPaymentModalForCategory('Tuition Fee', 0)}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel flex items-center gap-1.5 transition self-start sm:self-auto cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Record New Payment</span>
          </button>
        </div>

        <div role="region" aria-label="student profile data table 1" className="overflow-x-auto">
          <table className="w-full text-xs"><caption className="sr-only">student profile records table 1</caption>
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-700 text-slate-400 text-[10px] uppercase font-cinzel font-bold">
                <th scope="col" className="text-left py-3 px-3 whitespace-nowrap">Date Recorded (PH)</th>
                <th scope="col" className="text-left py-3 px-3 whitespace-nowrap">Official Receipt #</th>
                <th scope="col" className="text-left py-3 px-3 whitespace-nowrap">Fee Category</th>
                <th scope="col" className="text-left py-3 px-3 whitespace-nowrap">Description</th>
                <th scope="col" className="text-right py-3 px-3 whitespace-nowrap">Amount Paid</th>
                <th scope="col" className="text-left py-3 px-3 whitespace-nowrap">Method</th>
                <th scope="col" className="text-center py-3 px-3 whitespace-nowrap">Envelope Status</th>
                <th scope="col" className="text-center py-3 px-3 whitespace-nowrap">Digital Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {student.payments && student.payments.length > 0 ? (
                student.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/30 transition">
                    <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono text-[11px]">
                      {formatPHDateTime(p.date_recorded)}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-brand-600 dark:text-brand-300 whitespace-nowrap">
                      {p.or_number || 'N/A'}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-800 dark:text-white whitespace-nowrap">
                      {p.category_name || p.fee_type || 'Tuition Fee'}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                      {p.description}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {formatPeso(p.amount)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {p.payment_method}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {p.envelope_verified === 1 || p.anomaly_status === 'Verified_Cleared' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          Verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          Envelope Unchecked
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <button
                        onClick={() => setSelectedReceipt({
                          or_number: p.or_number,
                          date: p.date_recorded,
                          student_name: student.full_name,
                          student_id: student.student_id,
                          grade_level: student.grade_level,
                          section: resolveSection(student.grade_level, student.section),
                          parent_name: student.parent_name,
                          fee_type: p.category_name || p.fee_type || 'Tuition Fee',
                          description: p.description,
                          amount: p.amount,
                          payment_method: p.payment_method,
                          reference_number: p.reference_number || 'N/A',
                          remaining_balance: p.remaining_balance || 0,
                          school_year: student.school_year,
                          cashier_name: p.recorder_name || 'School Cashier'
                        })}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg text-[10px] font-semibold transition inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-brand-600 dark:text-brand-300 shrink-0" />
                        <span>View Digital OR</span>
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No payment collections recorded yet for this student.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showPaymentModal && (
        <Modal
          isOpen={showPaymentModal}
          onClose={() => {
            setShowPaymentModal(false);
            setReviewPayment(false);
          }}
          title="Record Payment Collection"
          maxWidth="max-w-lg"
          autoFocusClose={false}
        >
          <p className="text-xs text-slate-400 -mt-2 mb-5">
            Student: <span className="font-bold text-brand-600 dark:text-brand-300">{student.full_name}</span> ({student.grade_level})
          </p>
          {reviewPayment ? (
            <PaymentDoubleCheckReview
              studentName={student.full_name}
              gradeLevel={student.grade_level}
              orNumber={orNumber.trim()}
              feeType={feeType}
              amount={paymentAmount}
              paymentMethod={paymentMethod}
              referenceNumber={refNumber}
              remarks={remarks}
              submitting={submitting}
              submitLabel="Issue Receipt & Save Payment"
              onBack={() => setReviewPayment(false)}
              onConfirm={submitPayment}
            />
          ) : (
          <form onSubmit={handleReviewPayment} className="space-y-4">
              <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-widest block mb-1.5 font-cinzel flex items-center gap-1.5" htmlFor="physical-official-receipt-or-number">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Physical Official Receipt (OR) Number <span className="text-rose-500 dark:text-rose-400">*</span></span>
                  </label>
                  <input id="physical-official-receipt-or-number"
                    type="text"
                    required
                    value={orNumber}
                    onChange={(e) => setOrNumber(e.target.value)}
                    placeholder="Enter OR # from physical receipt (e.g. OR-2026-00412)"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-xl text-sm font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <DoubleVerifyField
                  id="confirm-profile-or-number"
                  name="confirm_or_number"
                  label="Re-enter OR Number (Double Verification)"
                  expectedValue={orNumber}
                  confirmValue={confirmOrNumber}
                  onChange={setConfirmOrNumber}
                  placeholder="Type exact OR # again"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block font-cinzel" htmlFor="fee-type">
                    Fee Category
                  </label>
                  {(() => {
                    const sched = student?.fee_schedules?.find(
                      (fs) => (fs.category_name || '').toLowerCase() === (feeType || '').toLowerCase()
                    );
                    if (!sched) return null;
                    const bal = Math.max(0, (sched.total_due || 0) - (sched.total_paid || 0));
                    return (
                      <span className={`text-[11px] font-bold font-mono px-2 py-0.5 rounded-md ${
                        bal === 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                      }`}>
                        Remaining: {formatPeso(bal)}
                      </span>
                    );
                  })()}
                </div>
                <select id="fee-type"
                  value={feeType}
                  onChange={(e) => {
                    const newType = e.target.value;
                    setFeeType(newType);
                    const sched = student?.fee_schedules?.find(
                      (fs) => (fs.category_name || '').toLowerCase() === (newType || '').toLowerCase()
                    );
                    const bal = sched ? Math.max(0, (sched.total_due || 0) - (sched.total_paid || 0)) : 0;
                    const gradeBenchmarks = getGradeFeeBenchmarks(student?.grade_level);
                    const matchedBenchmark = gradeBenchmarks.find(
                      (b) => b.category_name.toLowerCase() === newType.toLowerCase()
                    );
                    if (bal > 0) {
                      if (newType === 'Tuition Fee') {
                        const monthly = matchedBenchmark?.monthly || 1801;
                        setPaymentAmount(bal < monthly ? bal.toFixed(2) : monthly.toFixed(2));
                      } else if (newType === 'Energy Fee') {
                        const monthly = matchedBenchmark?.monthly || 300;
                        setPaymentAmount(bal < monthly ? bal.toFixed(2) : monthly.toFixed(2));
                      } else {
                        setPaymentAmount(bal.toFixed(2));
                      }
                    } else if (matchedBenchmark) {
                      if (newType === 'Tuition Fee') {
                        setPaymentAmount((matchedBenchmark.monthly || 1801).toFixed(2));
                      } else if (newType === 'Energy Fee') {
                        setPaymentAmount((matchedBenchmark.monthly || 300).toFixed(2));
                      } else {
                        setPaymentAmount(matchedBenchmark.total_due.toFixed(2));
                      }
                    } else {
                      setPaymentAmount('0.00');
                    }
                    setConfirmPaymentAmount('');
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
                >
                  {(() => {
                    const benchmarks = getGradeFeeBenchmarks(student?.grade_level);
                    return benchmarks.map((bm) => (
                      <option key={bm.category_name} value={bm.category_name}>
                        {bm.category_name} — {bm.sub_description}
                      </option>
                    ));
                  })()}
                </select>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block mb-1.5 font-cinzel" htmlFor="payment-amount">
                    Amount to Collect (₱)
                  </label>
                  <input id="payment-amount"
                    type="number"
                    step="0.01"
                    required
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-lg font-mono font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <DoubleVerifyField
                  id="confirm-profile-payment-amount"
                  name="confirm_payment_amount"
                  label="Re-enter Amount (₱) (Double Verification)"
                  type="number"
                  step="0.01"
                  numeric
                  expectedValue={paymentAmount}
                  confirmValue={confirmPaymentAmount}
                  onChange={setConfirmPaymentAmount}
                  placeholder="Re-enter exact peso amount"
                  required
                />

                {(() => {
                  const sched = student?.fee_schedules?.find(
                    (fs) => (fs.category_name || '').toLowerCase() === (feeType || '').toLowerCase()
                  );
                  if (!sched) return null;
                  const bal = Math.max(0, (sched.total_due || 0) - (sched.total_paid || 0));
                  const amt = parseFloat(paymentAmount) || 0;

                  if (bal === 0 && amt > 0) {
                    return (
                      <div className="mt-2.5 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold font-cinzel text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>ML Alert: Account Already Fully Paid</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Student has <strong>₱0.00</strong> outstanding balance for <strong>{feeType}</strong>. Recording payment of <strong>{formatPeso(amt)}</strong> will be flagged as a <strong>High-Risk Duplicate/Excess Anomaly (Score: 90.0+)</strong> in the ML Ledger.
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
                          Entered amount of <strong>{formatPeso(amt)}</strong> exceeds student's remaining balance of <strong>{formatPeso(bal)}</strong> by <strong>{formatPeso(overpay)}</strong> (+{pct}%).
                        </p>
                        <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">
                          • System will flag this as a <strong>CRITICAL ANOMALY (High Risk, Score: 95.0)</strong> for Cashier audit and verification.
                        </p>
                      </div>
                    );
                  }

                  return null;
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block mb-1.5 font-cinzel" htmlFor="payment-method">
                    Payment Method
                  </label>
                  <select id="payment-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-800 dark:text-white outline-none"
                  >
                    <option value="Cash">Cash (Window / Brown Envelope)</option>
                    <option value="Check">Check</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block mb-1.5 font-cinzel" htmlFor="reference-check">
                    Reference / Check #
                  </label>
                  <input id="reference-check"
                    type="text"
                    value={refNumber}
                    onChange={(e) => setRefNumber(e.target.value)}
                    placeholder="Optional reference"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-800 dark:text-white outline-none"
                  />
                </div>
              </div>

              {refNumber.trim() && (
                <DoubleVerifyField
                  id="confirm-profile-ref-number"
                  name="confirm_ref_number"
                  label="Re-enter Reference / Check # (Double Verification)"
                  expectedValue={refNumber}
                  confirmValue={confirmRefNumber}
                  onChange={setConfirmRefNumber}
                  placeholder="Type exact Reference / Check # again"
                  required
                />
              )}

              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block mb-1.5 font-cinzel" htmlFor="cashier-remarks-note">
                  Cashier Remarks / Note
                </label>
                <input id="cashier-remarks-note"
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Paid in cash at window, brown envelope reconciled"
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white outline-none"
                />
              </div>

            <div className="pt-3 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                data-initial-focus="true"
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-md transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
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

      {yearlyRecordData && (
        <YearlyRecordModal
          recordData={yearlyRecordData}
          onClose={() => setYearlyRecordData(null)}
        />
      )}

      <ConfirmModal
        isOpen={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={confirmArchiveToggle}
        title={archiveTarget?.is_archived ? 'Restore Student' : 'Archive Student'}
        message={
          archiveTarget?.is_archived
            ? `Restore ${archiveTarget.full_name} to the active Collections list?`
            : `Archive ${archiveTarget?.full_name}? They will be hidden from active collections, but their balance, fee schedules, and receipts will be kept.`
        }
        confirmLabel={archiveTarget?.is_archived ? 'Restore Student' : 'Archive Student'}
        tone={archiveTarget?.is_archived ? 'restore' : 'archive'}
        Icon={archiveTarget?.is_archived ? RotateCcw : Archive}
        busy={archiving}
      />
    </div>
  );
}

