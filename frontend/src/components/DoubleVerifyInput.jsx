import { AlertCircle, ArrowLeft, CheckCircle2, Lock, Pencil, ShieldCheck } from 'lucide-react';
import { formatPeso } from '../utils/schoolData';

/**
 * Returns the first 0-based character index where two trimmed strings differ,
 * or null when both match (or confirm is empty).
 */
export function findFirstMismatch(expected, confirm) {
  const a = String(expected ?? '').trim();
  const b = String(confirm ?? '').trim();
  if (!a || !b) return null;
  if (a === b) return null;

  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i++) {
    if (a[i] !== b[i]) {
      return {
        index: i,
        expectedChar: a[i],
        enteredChar: b[i],
        reason: `Differs at character #${i + 1}: expected '${a[i]}', typed '${b[i]}'`,
      };
    }
  }
  if (b.length < a.length) {
    return {
      index: limit,
      expectedChar: a[limit],
      enteredChar: '',
      reason: `Missing character #${limit + 1} ('${a[limit]}') — ${b.length} of ${a.length} chars entered`,
    };
  }
  return {
    index: limit,
    expectedChar: '',
    enteredChar: b[limit],
    reason: `Extra character at position #${limit + 1} ('${b[limit]}')`,
  };
}

/**
 * Exact numeric + decimal comparison for currency amounts.
 */
export function isAmountVerified(primary, confirm) {
  const aStr = String(primary ?? '').trim();
  const bStr = String(confirm ?? '').trim();
  if (!aStr || !bStr) return false;
  const aNum = Number(aStr);
  const bNum = Number(bStr);
  if (!Number.isFinite(aNum) || !Number.isFinite(bNum) || aNum <= 0) return false;
  return Math.abs(aNum - bNum) < 0.005;
}

export function DoubleVerifyField({
  id,
  name,
  label,
  expectedValue,
  confirmValue,
  onChange,
  type = 'text',
  step,
  placeholder,
  required = false,
  mono = true,
  numeric = false,
}) {
  const expectedTrimmed = String(expectedValue ?? '').trim();
  const confirmTrimmed = String(confirmValue ?? '').trim();

  let mismatch = null;
  let matched = false;

  if (expectedTrimmed && confirmTrimmed) {
    if (numeric) {
      const eNum = Number(expectedTrimmed);
      const cNum = Number(confirmTrimmed);
      if (Number.isFinite(eNum) && Number.isFinite(cNum) && Math.abs(eNum - cNum) < 0.005) {
        matched = true;
      } else {
        const strDiff = findFirstMismatch(expectedTrimmed, confirmTrimmed);
        mismatch = strDiff || {
          reason: `Entered amount (${confirmTrimmed}) does not match (${expectedTrimmed})`,
        };
      }
    } else {
      mismatch = findFirstMismatch(expectedTrimmed, confirmTrimmed);
      matched = !mismatch;
    }
  }

  const errorId = `${id}-status`;
  const borderClass = mismatch
    ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
    : matched
    ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500'
    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500';

  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest block font-cinzel"
      >
        {label} {required && <span className="text-rose-500 dark:text-rose-400">*</span>}
      </label>
      <input
        id={id}
        name={name || id}
        type={type}
        step={step}
        required={required}
        value={confirmValue}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={Boolean(mismatch)}
        aria-describedby={errorId}
        className={`w-full px-3.5 py-2 bg-white dark:bg-slate-900 border rounded-xl text-sm ${
          mono ? 'font-mono font-bold' : 'font-semibold'
        } text-slate-900 dark:text-white outline-none focus:ring-2 transition ${borderClass}`}
      />
      <p id={errorId} aria-live="polite" className="text-[11px] flex items-center gap-1.5 min-h-[1rem]">
        {mismatch ? (
          <span className="text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{mismatch.reason}</span>
          </span>
        ) : matched ? (
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Exact match verified</span>
          </span>
        ) : expectedTrimmed ? (
          <span className="text-slate-400 dark:text-slate-400">
            Re-enter carefully to catch single-character typos.
          </span>
        ) : null}
      </p>
    </div>
  );
}

export function PresetAmountVerifyField({
  id,
  confirmId,
  amount,
  onAmountChange,
  confirmAmount,
  onConfirmAmountChange,
  isCustomAmount,
  onToggleCustomAmount,
  presetAmount,
  presetLabel = 'Fixed Monthly / Balance Preset',
}) {
  return (
    <div className="space-y-3">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor={id}
            className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-widest font-cinzel flex items-center gap-1.5"
          >
            <span>Amount to Collect (₱)</span>
            {!isCustomAmount && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 normal-case font-sans">
                <Lock className="w-2.5 h-2.5 shrink-0" />
                Fixed
              </span>
            )}
          </label>
          <button
            type="button"
            onClick={() => onToggleCustomAmount(!isCustomAmount)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-brand-700 dark:text-brand-300 transition cursor-pointer"
          >
            <Pencil className="w-3 h-3 shrink-0" />
            <span>
              {isCustomAmount
                ? `Use Fixed (${formatPeso(Number(presetAmount) || 0)})`
                : 'Change Amount'}
            </span>
          </button>
        </div>
        <input
          id={id}
          name="amount"
          type="number"
          step="0.01"
          required
          readOnly={!isCustomAmount}
          value={amount}
          onChange={(e) => onAmountChange(e.target.value)}
          placeholder="0.00"
          className={`w-full px-3.5 py-2.5 rounded-xl text-lg font-mono font-bold outline-none transition border ${
            isCustomAmount
              ? 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500'
              : 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 cursor-not-allowed'
          }`}
        />
        {!isCustomAmount && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            {presetLabel}. Click <strong className="font-semibold text-slate-700 dark:text-slate-200">Change Amount</strong> above if collecting a partial or custom payment.
          </p>
        )}
      </div>

      {isCustomAmount && (
        <DoubleVerifyField
          id={confirmId}
          name="confirm_custom_amount"
          label="Re-enter Custom Amount (₱) (Double Verification)"
          type="number"
          step="0.01"
          numeric
          expectedValue={amount}
          confirmValue={confirmAmount}
          onChange={onConfirmAmountChange}
          placeholder="Re-enter custom peso amount"
          required
        />
      )}
    </div>
  );
}

export function PaymentDoubleCheckReview({
  studentName,
  gradeLevel,
  orNumber,
  feeType,
  amount,
  paymentMethod,
  referenceNumber,
  remarks,
  submitting,
  submitLabel,
  onBack,
  onConfirm,
}) {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-1">
        <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-bold font-cinzel text-xs uppercase tracking-wider">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Final Cashier Double-Verification</span>
        </div>
        <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
          Inspect every character and figure below before issuing the Official Receipt.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
        <div className="col-span-2">
          <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Student</dt>
          <dd className="font-bold text-slate-900 dark:text-white mt-0.5">
            {studentName} <span className="text-slate-500 font-normal">({gradeLevel})</span>
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Official Receipt #</dt>
          <dd className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 break-all">
            {orNumber}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Amount to Record</dt>
          <dd className="font-mono font-black text-base text-slate-900 dark:text-white mt-0.5">
            {formatPeso(Number(amount) || 0)}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Fee Category</dt>
          <dd className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{feeType}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Payment Method</dt>
          <dd className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{paymentMethod}</dd>
        </div>
        {referenceNumber?.trim() && (
          <div className="col-span-2">
            <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Reference / Check #</dt>
            <dd className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5 break-all">
              {referenceNumber.trim()}
            </dd>
          </div>
        )}
        {remarks?.trim() && (
          <div className="col-span-2">
            <dt className="text-[10px] uppercase font-bold text-slate-400 font-cinzel">Cashier Remarks</dt>
            <dd className="text-slate-700 dark:text-slate-300 mt-0.5 break-words">{remarks.trim()}</dd>
          </div>
        )}
      </dl>

      <div className="pt-2 flex gap-2 justify-end">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Edit</span>
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={submitting}
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-md transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>{submitting ? 'Saving...' : submitLabel || 'Confirm & Save Payment'}</span>
        </button>
      </div>
    </div>
  );
}
