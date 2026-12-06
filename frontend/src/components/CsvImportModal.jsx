import { useState } from 'react';
import { Upload, Download, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import api from '../api';
import { useToast } from './Toast';
import Modal from './Modal';

export default function CsvImportModal({ isOpen, onClose, onImported }) {
  const addToast = useToast();
  const [csvFile, setCsvFile] = useState(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [checkingCsv, setCheckingCsv] = useState(false);
  const [csvResult, setCsvResult] = useState(null);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateCheck, setDuplicateCheck] = useState(null);

  const resetAndClose = () => {
    setCsvFile(null);
    setCsvResult(null);
    setShowDuplicateModal(false);
    setDuplicateCheck(null);
    onClose?.();
  };

  const handleDownloadTemplate = async () => {
    try {
      const res = await api.get('/students/csv-template', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'CCA_Students_Import_Template.csv');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      addToast('CSV Template downloaded successfully', 'info');
    } catch {
      addToast('Failed to download CSV template', 'error');
    }
  };

  const buildCsvFormData = () => {
    const formData = new FormData();
    formData.append('file', csvFile);
    return formData;
  };

  const runCsvImport = async (skipDuplicates = false) => {
    setImportingCsv(true);
    try {
      const res = await api.post('/students/import-csv', buildCsvFormData(), {
        params: skipDuplicates ? { skip_duplicates: true } : {},
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const ignored = res.data.duplicate_count || 0;
      addToast(
        `Imported ${res.data.imported_count} students! ` +
          `(${res.data.updated_existing_count} updated/existing${ignored ? `, ${ignored} duplicate rows ignored` : ''})`,
        'success'
      );
      setCsvResult(res.data);
      setCsvFile(null);
      setShowDuplicateModal(false);
      setDuplicateCheck(null);
      onImported?.(res.data);
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to import CSV file', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleImportCsv = async (e) => {
    e.preventDefault();
    if (!csvFile) {
      addToast('Please select a CSV file to upload', 'error');
      return;
    }
    setCheckingCsv(true);
    try {
      const res = await api.post('/students/check-csv-duplicates', buildCsvFormData(), {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data.has_duplicates) {
        setDuplicateCheck(res.data);
        setShowDuplicateModal(true);
        return;
      }
      await runCsvImport(false);
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to check CSV for duplicates', 'error');
    } finally {
      setCheckingCsv(false);
    }
  };

  return (
    <>
      {isOpen && (
        <Modal
          isOpen={isOpen}
          onClose={resetAndClose}
          title={
            <span className="inline-flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4" />
              Import Enrolled Students (CSV)
            </span>
          }
          maxWidth="max-w-lg"
        >
          <p className="text-[11px] text-slate-400 -mt-2 mb-5">
            Sync registrar student roster, grade-level fees &amp; initial LRN passwords
          </p>
          <form onSubmit={handleImportCsv} className="space-y-4">
            <div className="p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-2">
              <p className="font-semibold text-slate-800 dark:text-white">Registrar Sync Format:</p>
              <p>
                1. Required: <code>student_id</code> (LRN), <code>full_name</code>, <code>grade_level</code>.
                Use <code>Last, First, Middle</code> for names (e.g. <code>Lopez, Ana, Patricia</code>). Section auto-syncs by grade level.
              </p>
              <p>
                2. Each newly imported student automatically receives all 5 CCA grade-level fee schedules (Tuition, Registration, Books, Energy &amp; Other Fees) and a unique LRN-generated initial password.
              </p>
              <p>
                3. Duplicates in the CSV or already in the system are detected before upload. Keep LRNs formatted as Text in Excel.
              </p>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-brand-600 dark:text-brand-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Sample Template (.CSV)</span>
              </button>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel" htmlFor="choose-csv-file">
                Choose CSV File
              </label>
              <input
                id="choose-csv-file"
                name="csvFile"
                type="file"
                accept=".csv"
                required
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 cursor-pointer"
              />
            </div>

            {csvResult && csvResult.imported_students?.length > 0 && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs space-y-2">
                <p className="font-bold text-emerald-800 dark:text-emerald-300 font-cinzel uppercase">
                  Enrolled Students Synced ({csvResult.imported_students.length})
                </p>
                <div className="max-h-36 overflow-y-auto divide-y divide-emerald-200/60 dark:divide-emerald-800/50">
                  {csvResult.imported_students.map((st, i) => (
                    <div key={i} className="py-1 flex justify-between font-mono text-[11px]">
                      <span className="text-slate-700 dark:text-slate-200 truncate pr-2">
                        {st.student_id} ({st.full_name})
                      </span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                        {st.initial_password || `${st.grade_level} Fees Assigned`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 flex gap-2 justify-end">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={importingCsv || checkingCsv}
                className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{checkingCsv ? 'Checking Duplicates...' : importingCsv ? 'Importing Records...' : 'Upload & Sync'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showDuplicateModal && duplicateCheck && (
        <Modal
          isOpen={showDuplicateModal}
          onClose={() => { setShowDuplicateModal(false); setDuplicateCheck(null); setCsvFile(null); }}
          title={
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300" />
              Duplicate data detected
            </span>
          }
          maxWidth="max-w-2xl"
          busy={importingCsv}
          autoFocusClose={false}
        >
          <p className="text-xs text-slate-500 dark:text-slate-400 -mt-2 mb-5">
            {duplicateCheck.duplicate_count} duplicate row(s) found out of {duplicateCheck.total_rows}.
            You can cancel, or continue and skip the duplicate rows.
          </p>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-300 font-cinzel">
                  Rows to import
                </p>
                <p className="text-xl font-black font-mono text-emerald-800 dark:text-emerald-200">
                  {duplicateCheck.unique_count}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-300 font-cinzel">
                  Rows to skip
                </p>
                <p className="text-xl font-black font-mono text-amber-800 dark:text-amber-200">
                  {duplicateCheck.duplicate_count}
                </p>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700">
              {duplicateCheck.duplicates.map((dup, idx) => (
                <div key={`${dup.row}-${idx}`} className="p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-800 dark:text-white truncate">
                      Row {dup.row}: {dup.full_name || 'Unnamed student'}
                    </p>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase font-cinzel border shrink-0 bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                      {dup.type === 'existing_system' ? 'Already in system' : 'Repeated in CSV'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                    {dup.student_id || 'No LRN'} • {dup.grade_level}
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">{dup.reason}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-5 mt-5 border-t border-slate-100 dark:border-slate-700 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { setShowDuplicateModal(false); setDuplicateCheck(null); setCsvFile(null); }}
              data-initial-focus="true"
              className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Cancel Upload
            </button>
            <button
              type="button"
              disabled={importingCsv}
              onClick={() => runCsvImport(true)}
              className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{importingCsv ? 'Importing Records...' : 'Skip Duplicates & Import'}</span>
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
