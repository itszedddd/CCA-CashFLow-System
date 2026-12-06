import { useState, useEffect } from 'react';
import {
  ShieldCheck, Search, UserCheck, UserX, Users, Shield, Briefcase,
  Eye, EyeOff, KeyRound, Copy, Plus, Edit2, Trash2, GraduationCap
} from 'lucide-react';
import api from '../api';
import { useToast } from '../components/Toast';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import { formatPHDateTime } from '../utils/schoolData';

const ROLE_BADGE_STYLES = {
  SuperAdmin: 'bg-brand-50 text-brand-800 border-brand-200 dark:bg-brand-950/60 dark:text-brand-200 dark:border-brand-800',
  Admin: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  Registrar: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800',
  Cashier: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
};

const ROLE_AVATAR_BG = {
  SuperAdmin: 'bg-brand-900',
  Admin: 'bg-amber-600',
  Registrar: 'bg-sky-600',
  Cashier: 'bg-emerald-600',
};

const EMPTY_FORM = {
  username: '',
  full_name: '',
  role: 'Cashier',
  password: '',
  is_active: 1,
};

export default function AdminUsers({ currentUser }) {
  const addToast = useToast();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [revealedIds, setRevealedIds] = useState({});

  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formState, setFormState] = useState(EMPTY_FORM);
  const [showFormPw, setShowFormPw] = useState(false);
  const [saving, setSaving] = useState(false);

  const [resetTarget, setResetTarget] = useState(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    fetchUsers();
  }, [roleFilter, searchQuery]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const params = {};
      if (roleFilter !== 'All') params.role = roleFilter;
      if (searchQuery.trim()) params.q = searchQuery.trim();
      const res = await api.get('/users/', { params });
      setUsers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to load user accounts', 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggleReveal = (id) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyCredentials = (user) => {
    navigator.clipboard.writeText(
      `CCA FlowSys Staff Login\nUsername: ${user.username}\nRole: ${user.role}\nPassword: ${user.initial_password}`
    );
    addToast(`Copied credentials for ${user.username}`, 'info');
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setFormState(EMPTY_FORM);
    setShowFormPw(false);
    setShowUserModal(true);
  };

  const openEditModal = (u) => {
    setEditingUser(u);
    setFormState({
      username: u.username,
      full_name: u.full_name || '',
      role: u.role || 'Cashier',
      password: '',
      is_active: u.is_active ? 1 : 0,
    });
    setShowFormPw(false);
    setShowUserModal(true);
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (!formState.username.trim() || !formState.full_name.trim()) {
      addToast('Username and full name are required.', 'error');
      return;
    }
    if (!editingUser && formState.password.trim().length < 6) {
      addToast('Password must be at least 6 characters long.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        await api.put(`/users/${editingUser.id}`, {
          username: formState.username.trim(),
          full_name: formState.full_name.trim(),
          role: formState.role,
          is_active: Number(formState.is_active) ? 1 : 0,
        });
        addToast(`Updated account for ${formState.username.trim()}`, 'success');
      } else {
        await api.post('/users/', {
          username: formState.username.trim(),
          full_name: formState.full_name.trim(),
          role: formState.role,
          password: formState.password.trim(),
          is_active: Number(formState.is_active) ? 1 : 0,
        });
        addToast(`Created ${formState.role} account ${formState.username.trim()}`, 'success');
      }
      setShowUserModal(false);
      fetchUsers();
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to save user account', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openResetModal = (u) => {
    setResetTarget(u);
    setResetPasswordVal('password123');
    setShowResetPw(false);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordVal.trim().length < 6) {
      addToast('New password must be at least 6 characters long.', 'error');
      return;
    }
    setResetting(true);
    try {
      await api.post(`/users/${resetTarget.id}/reset-password`, {
        new_password: resetPasswordVal.trim(),
      });
      addToast(`Password reset for ${resetTarget.username}`, 'success');
      setResetTarget(null);
      fetchUsers();
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to reset password', 'error');
    } finally {
      setResetting(false);
    }
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/users/${deleteTarget.id}`);
      addToast(`Deleted account ${deleteTarget.username}`, 'success');
      setDeleteTarget(null);
      fetchUsers();
    } catch (err) {
      addToast(err.response?.data?.detail || 'Failed to delete user account', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalCount = users.length;
  const activeCount = users.filter((u) => u.is_active).length;
  const adminOwnerCount = users.filter((u) => (u.role || '').toLowerCase() === 'admin' && u.is_active).length;
  const registrarCount = users.filter((u) => (u.role || '').toLowerCase() === 'registrar' && u.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-2 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-cinzel uppercase">
              SuperAdmin Accounts &amp; Credentials
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider font-cinzel shadow-md flex items-center gap-2 transition cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Staff Account</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-cinzel">Total Staff Accounts</p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white font-mono mt-1">{totalCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
          <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider font-cinzel">Active Accounts</p>
          <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono mt-1">{activeCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
          <p className="text-[10px] font-bold text-amber-600 dark:text-amber-300 uppercase tracking-wider font-cinzel">School Owners (Admin)</p>
          <p className="text-2xl font-extrabold text-amber-700 dark:text-amber-300 font-mono mt-1">{adminOwnerCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm">
          <p className="text-[10px] font-bold text-sky-600 dark:text-sky-300 uppercase tracking-wider font-cinzel">Registrars</p>
          <p className="text-2xl font-extrabold text-sky-700 dark:text-sky-300 font-mono mt-1">{registrarCount}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck className="w-4 h-4 text-brand-600 dark:text-brand-300" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider font-cinzel text-slate-800 dark:text-white">
              SuperAdmin
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Manages all entity accounts, roles, account statuses, and initial/reset credentials across staff and student portals.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <Shield className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider font-cinzel text-slate-800 dark:text-white">
              Admin (School Owner)
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            View-only access to school revenue analytics, end-of-year financial statements, collection reports, and system audit trail.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <GraduationCap className="w-4 h-4 text-sky-600 dark:text-sky-300" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider font-cinzel text-slate-800 dark:text-white">
              Registrar
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Enrolls students via CSV or manual entry and auto-assigns standard grade-level fee balances for Cashier collection.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <Briefcase className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider font-cinzel text-slate-800 dark:text-white">
              Cashier
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Accesses enrolled student accounts, records payments, issues ORs, resolves ML anomalies, and prepares reports.
          </p>
        </div>
      </div>

      <search>
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="search"
              name="staffSearch"
              aria-label="Search staff username or full name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search username or full name..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <select
            aria-label="Filter by staff role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full sm:w-52 px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white outline-none"
          >
            <option value="All">All Staff Roles</option>
            <option value="SuperAdmin">SuperAdmin</option>
            <option value="Admin">Admin (School Owner)</option>
            <option value="Registrar">Registrar</option>
            <option value="Cashier">Cashier</option>
          </select>
        </div>
      </search>

      <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md overflow-hidden">
        <div tabIndex={0} role="region" aria-label="SuperAdmin staff account directory" className="overflow-x-auto">
          <table className="w-full text-xs">
            <caption className="sr-only">Staff accounts and credential records</caption>
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-slate-500 text-[10px] uppercase font-cinzel font-bold">
                <th scope="col" className="py-3.5 px-4 text-left">Staff Member</th>
                <th scope="col" className="py-3.5 px-4 text-left">Username / Login Email</th>
                <th scope="col" className="py-3.5 px-4 text-left">Role</th>
                <th scope="col" className="py-3.5 px-4 text-left">Account Password</th>
                <th scope="col" className="py-3.5 px-4 text-left">Status</th>
                <th scope="col" className="py-3.5 px-4 text-left">Created (PHT)</th>
                <th scope="col" className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-cinzel">
                    Loading user accounts...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No user accounts found matching filters.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const isRevealed = Boolean(revealedIds[u.id]);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition">
                      <th scope="row" className="py-3 px-4 text-left font-normal">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-white text-xs shrink-0 ${
                              ROLE_AVATAR_BG[u.role] || 'bg-slate-600'
                            }`}
                          >
                            {(u.full_name || u.username || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900 dark:text-white">
                              {u.full_name || u.username}{' '}
                              {isSelf && (
                                <span className="ml-1 text-[10px] font-semibold text-brand-600 dark:text-brand-300">
                                  (You)
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-slate-400 font-mono">ID #{u.id}</p>
                          </div>
                        </div>
                      </th>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {u.username}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            ROLE_BADGE_STYLES[u.role] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {u.password_changed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                            Changed by User (Reset to assign)
                          </span>
                        ) : u.initial_password ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800">
                            <code className="font-mono font-bold text-amber-900 dark:text-amber-200 text-xs">
                              {isRevealed ? u.initial_password : '••••••••••'}
                            </code>
                            <button
                              type="button"
                              onClick={() => toggleReveal(u.id)}
                              aria-pressed={isRevealed}
                              aria-label={isRevealed ? `Hide password for ${u.username}` : `Show password for ${u.username}`}
                              className="text-amber-700 hover:text-amber-900 dark:text-amber-300 cursor-pointer p-0.5"
                              title={isRevealed ? 'Hide password' : 'Show password'}
                            >
                              {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyCredentials(u)}
                              aria-label={`Copy credentials for ${u.username}`}
                              className="text-amber-700 hover:text-amber-900 dark:text-amber-300 cursor-pointer p-0.5"
                              title="Copy login credentials"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px]">Click Reset PW to assign</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {u.is_active ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                            <UserCheck className="w-3 h-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
                            <UserX className="w-3 h-3" />
                            Deactivated
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 text-[11px] font-mono whitespace-nowrap">
                        {u.created_at ? formatPHDateTime(u.created_at) : 'Seeded'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openResetModal(u)}
                            className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            title="Assign or reset password"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset PW</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            aria-label={`Edit account ${u.username}`}
                            className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            title="Edit account"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              aria-label={`Delete account ${u.username}`}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="Delete account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showUserModal && (
        <Modal
          isOpen={showUserModal}
          onClose={() => setShowUserModal(false)}
          title={editingUser ? 'Edit Staff Account' : 'Create Staff Account'}
          maxWidth="max-w-md"
          busy={saving}
        >
          <form onSubmit={handleSaveUser} className="space-y-4">
            <div>
              <label htmlFor="staff-username" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                Username / Login Email <span className="text-rose-500">*</span>
              </label>
              <input
                id="staff-username"
                name="username"
                type="text"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={formState.username}
                onChange={(e) => setFormState({ ...formState, username: e.target.value })}
                placeholder="e.g. registrar@cca.edu.ph"
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label htmlFor="staff-fullname" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                Full Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="staff-fullname"
                name="fullName"
                type="text"
                required
                autoComplete="name"
                value={formState.full_name}
                onChange={(e) => setFormState({ ...formState, full_name: e.target.value })}
                placeholder="e.g. Elena Cruz"
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="staff-role" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                  Entity Role
                </label>
                <select
                  id="staff-role"
                  name="role"
                  value={formState.role}
                  onChange={(e) => setFormState({ ...formState, role: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none"
                >
                  <option value="SuperAdmin">SuperAdmin</option>
                  <option value="Admin">Admin (School Owner)</option>
                  <option value="Registrar">Registrar</option>
                  <option value="Cashier">Cashier</option>
                </select>
              </div>
              <div>
                <label htmlFor="staff-status" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                  Account Status
                </label>
                <select
                  id="staff-status"
                  name="isActive"
                  value={formState.is_active}
                  onChange={(e) => setFormState({ ...formState, is_active: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none"
                >
                  <option value={1}>Active</option>
                  <option value={0}>Deactivated</option>
                </select>
              </div>
            </div>

            {!editingUser && (
              <div>
                <label htmlFor="staff-password" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                  Initial Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="staff-password"
                    name="password"
                    type={showFormPw ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={formState.password}
                    onChange={(e) => setFormState({ ...formState, password: e.target.value })}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2 pr-10 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-brand-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormPw((p) => !p)}
                    aria-pressed={showFormPw}
                    aria-label={showFormPw ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showFormPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                disabled={saving}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold uppercase font-cinzel cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Create Account'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {resetTarget && (
        <Modal
          isOpen={Boolean(resetTarget)}
          onClose={() => setResetTarget(null)}
          title={`Reset Password — ${resetTarget.username}`}
          maxWidth="max-w-md"
          busy={resetting}
        >
          <form onSubmit={handleResetPassword} className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Assign a new password for <strong>{resetTarget.full_name}</strong> ({resetTarget.role}). It will remain visible to SuperAdmin until the user updates it.
            </p>
            <div>
              <label htmlFor="reset-staff-password" className="text-[11px] font-bold text-slate-500 uppercase tracking-widest block mb-1 font-cinzel">
                New Assigned Password <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  id="reset-staff-password"
                  name="newPassword"
                  type={showResetPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="w-full px-3.5 py-2 pr-10 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPw((p) => !p)}
                  aria-pressed={showResetPw}
                  aria-label={showResetPw ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                disabled={resetting}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold uppercase font-cinzel cursor-pointer disabled:opacity-50"
              >
                {resetting ? 'Updating...' : 'Assign Password'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteUser}
        title="Delete Staff Account"
        message={
          deleteTarget
            ? `Permanently delete ${deleteTarget.full_name} (${deleteTarget.username})? Accounts with recorded financial transactions must be deactivated instead.`
            : ''
        }
        confirmLabel="Delete Account"
        tone="danger"
        Icon={Trash2}
        busy={deleting}
      />
    </div>
  );
}
