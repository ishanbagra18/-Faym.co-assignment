import React, { useState, useEffect, useRef } from 'react';
import { 
  Users, 
  Wallet, 
  Clock, 
  Plus, 
  Zap, 
  DollarSign, 
  Tag, 
  History, 
  Check, 
  X, 
  RotateCcw, 
  AlertCircle,
  TrendingUp,
  Building,
  CheckCircle,
  AlertTriangle
} from 'lucide-react';

const API_BASE = '/api';

function App() {
  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [userData, setUserData] = useState(null);
  const [sales, setSales] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [brands, setBrands] = useState([]);
  const [cooldownTime, setCooldownTime] = useState('');
  const [toasts, setToasts] = useState([]);
  const [isLoading, setIsLoading] = useState({
    users: false,
    balance: false,
    sales: false,
    transactions: false,
    brands: false,
    advance: false,
    withdraw: false,
    createSale: false,
  });

  // Modal States
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [newSaleBrandId, setNewSaleBrandId] = useState('');
  const [newSaleEarning, setNewSaleEarning] = useState('');

  const countdownIntervalRef = useRef(null);

  // ============================================================
  // TOAST NOTIFICATIONS
  // ============================================================
  const showToast = (message, type = 'info') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  // ============================================================
  // LOAD INITIAL DATA
  // ============================================================
  useEffect(() => {
    loadUsers();
    loadBrands();
  }, []);

  useEffect(() => {
    if (selectedUserId) {
      refreshAll();
    } else {
      clearUserData();
    }
  }, [selectedUserId]);

  const loadUsers = async () => {
    setIsLoading(prev => ({ ...prev, users: true }));
    try {
      const res = await fetch(`${API_BASE}/users`);
      const data = await res.json();
      setUsers(data.users || []);
    } catch (err) {
      showToast('Failed to load users', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, users: false }));
    }
  };

  const loadBrands = async () => {
    setIsLoading(prev => ({ ...prev, brands: true }));
    try {
      const res = await fetch(`${API_BASE}/brands`);
      const data = await res.json();
      setBrands(data.brands || []);
    } catch (err) {
      console.error('Failed to load brands:', err);
    } finally {
      setIsLoading(prev => ({ ...prev, brands: false }));
    }
  };

  const refreshAll = async () => {
    if (!selectedUserId) return;
    await Promise.all([
      loadBalance(),
      loadSales(),
      loadTransactions(),
    ]);
  };

  const clearUserData = () => {
    setUserData(null);
    setSales([]);
    setTransactions([]);
    setCooldownTime('');
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
    }
  };

  // ============================================================
  // DATA GETTERS
  // ============================================================
  const loadBalance = async () => {
    if (!selectedUserId) return;
    setIsLoading(prev => ({ ...prev, balance: true }));
    try {
      const res = await fetch(`${API_BASE}/users/${selectedUserId}/balance`);
      const data = await res.json();
      setUserData(data);

      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
      }

      if (!data.can_withdraw && data.retry_after_date) {
        const retryDate = new Date(data.retry_after_date);
        startCooldownCountdown(retryDate);
      } else {
        setCooldownTime('');
      }
    } catch (err) {
      showToast('Failed to load user balance', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, balance: false }));
    }
  };

  const loadSales = async () => {
    if (!selectedUserId) return;
    setIsLoading(prev => ({ ...prev, sales: true }));
    try {
      const res = await fetch(`${API_BASE}/sales?userId=${selectedUserId}`);
      const data = await res.json();
      setSales(data.sales || []);
    } catch (err) {
      showToast('Failed to load sales list', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, sales: false }));
    }
  };

  const loadTransactions = async () => {
    if (!selectedUserId) return;
    setIsLoading(prev => ({ ...prev, transactions: true }));
    try {
      const res = await fetch(`${API_BASE}/users/${selectedUserId}/transactions`);
      const data = await res.json();
      setTransactions(data.transactions || []);
    } catch (err) {
      showToast('Failed to load transactions list', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, transactions: false }));
    }
  };

  const startCooldownCountdown = (retryDate) => {
    const updateCountdown = () => {
      const diff = retryDate.getTime() - Date.now();
      if (diff <= 0) {
        setCooldownTime('');
        if (countdownIntervalRef.current) {
          clearInterval(countdownIntervalRef.current);
        }
        loadBalance();
        return;
      }
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      setCooldownTime(`Retry in ${hours}h ${minutes}m ${seconds}s`);
    };

    updateCountdown();
    countdownIntervalRef.current = setInterval(updateCountdown, 1000);
  };

  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
      }
    };
  }, []);

  // ============================================================
  // SYSTEM ACTIONS
  // ============================================================
  const handleRunAdvancePayout = async () => {
    setIsLoading(prev => ({ ...prev, advance: true }));
    try {
      const res = await fetch(`${API_BASE}/payouts/advance/run`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showToast(
          `Job finished. Processed ${data.processedCount} sales. Total advance paid: ₹${data.totalAdvancePaid.toFixed(2)}`,
          'success'
        );
        refreshAll();
      } else {
        showToast(data.error || 'Job failed', 'error');
      }
    } catch (err) {
      showToast('Failed to run advance payout job', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, advance: false }));
    }
  };

  const handleReconcileSale = async (saleId, status) => {
    try {
      const res = await fetch(`${API_BASE}/sales/${saleId}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`Sale reconciled successfully as ${status}`, 'success');
        refreshAll();
      } else {
        showToast(data.error || `Failed to reconcile sale`, 'error');
      }
    } catch (err) {
      showToast(`Reconciliation request failed`, 'error');
    }
  };

  const handleConfirmWithdrawal = async () => {
    const amount = parseFloat(withdrawAmount);
    if (!amount || amount <= 0) {
      showToast('Please enter a valid amount', 'error');
      return;
    }

    setIsLoading(prev => ({ ...prev, withdraw: true }));
    try {
      const res = await fetch(`${API_BASE}/withdrawals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ userId: selectedUserId, amount }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        showToast(`Withdrawal of ₹${amount.toFixed(2)} initiated!`, 'success');
        setIsWithdrawModalOpen(false);
        setWithdrawAmount('');
        refreshAll();
      } else {
        showToast(data.error || 'Withdrawal failed', 'error');
      }
    } catch (err) {
      showToast('Withdrawal network request failed', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, withdraw: false }));
    }
  };

  const handleConfirmCreateSale = async () => {
    const earning = parseFloat(newSaleEarning);
    if (!newSaleBrandId) {
      showToast('Please select a brand', 'error');
      return;
    }
    if (!earning || earning <= 0) {
      showToast('Earning must be greater than zero', 'error');
      return;
    }

    setIsLoading(prev => ({ ...prev, createSale: true }));
    try {
      const res = await fetch(`${API_BASE}/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: selectedUserId,
          brand_id: newSaleBrandId,
          earning,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`Sale of ₹${earning.toFixed(2)} created successfully!`, 'success');
        setIsSaleModalOpen(false);
        setNewSaleEarning('');
        refreshAll();
      } else {
        showToast(data.error || 'Failed to create sale', 'error');
      }
    } catch (err) {
      showToast('Network request failed', 'error');
    } finally {
      setIsLoading(prev => ({ ...prev, createSale: false }));
    }
  };

  const handleFailWithdrawal = async (txnId) => {
    try {
      const res = await fetch(`${API_BASE}/withdrawals/${txnId}/fail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'failed' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Withdrawal failed simulated. Balance refunded and cooldown reset!', 'success');
        refreshAll();
      } else {
        showToast(data.error || 'Failed to trigger recovery', 'error');
      }
    } catch (err) {
      showToast('Failed to trigger withdrawal recovery', 'error');
    }
  };

  // ============================================================
  // UI FORMATTERS
  // ============================================================
  const formatDate = (isoStr) => {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen pb-12 text-slate-100 selection:bg-cyan-500 selection:text-slate-900">
      
      {/* Toast Notification Layer */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div 
            key={t.id} 
            className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-lg border shadow-xl bg-slate-900 border-slate-800 max-w-sm transition-all duration-300 animate-slide-in
              ${t.type === 'success' ? 'border-l-4 border-l-emerald-500' : ''}
              ${t.type === 'error' ? 'border-l-4 border-l-rose-500' : ''}
              ${t.type === 'info' ? 'border-l-4 border-l-cyan-500' : ''}
            `}
          >
            <span>
              {t.type === 'success' && <Check className="w-5 h-5 text-emerald-500" />}
              {t.type === 'error' && <X className="w-5 h-5 text-rose-500" />}
              {t.type === 'info' && <AlertCircle className="w-5 h-5 text-cyan-500" />}
            </span>
            <span className="text-sm font-medium">{t.message}</span>
          </div>
        ))}
      </div>

      {/* Navigation Header */}
      <header className="sticky top-0 z-40 border-b bg-slate-950/80 backdrop-blur-xl border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <DollarSign className="w-5 h-5 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <span className="font-extrabold text-lg bg-gradient-to-r from-cyan-400 via-indigo-200 to-white bg-clip-text text-transparent tracking-tight">
                PayoutManager
              </span>
              <span className="hidden sm:inline-block ml-2 px-2 py-0.5 text-[10px] font-semibold bg-slate-900 border border-slate-800 text-slate-400 rounded-full">
                Affiliate Portal
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Users className="w-4 h-4 text-slate-400" />
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="bg-slate-900 text-slate-200 border border-slate-800 rounded-lg px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:border-transparent transition-all cursor-pointer"
            >
              <option value="">Choose active user...</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Main Grid Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 flex flex-col gap-6">
        
        {/* KPI Dashboard Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Card 1: Balance */}
          <div className="bg-slate-900/40 backdrop-blur border border-slate-900 rounded-2xl p-6 hover:border-slate-800 transition-all group">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Withdrawable Balance
              </span>
              <Wallet className="w-5 h-5 text-cyan-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-3xl font-extrabold bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              {userData ? `₹${userData.withdrawable_balance.toFixed(2)}` : '₹0.00'}
            </div>
            <p className="text-xs text-slate-400 mt-2">
              {userData ? `Active session for ${userData.name}` : 'Select a user to activate account'}
            </p>
          </div>

          {/* Card 2: Cooldown Status */}
          <div className="bg-slate-900/40 backdrop-blur border border-slate-900 rounded-2xl p-6 hover:border-slate-800 transition-all group">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Withdrawal Rule Status
              </span>
              <Clock className="w-5 h-5 text-indigo-500 group-hover:scale-110 transition-transform" />
            </div>
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${userData?.can_withdraw ? 'bg-emerald-500 shadow-lg shadow-emerald-500/20' : (userData ? 'bg-amber-500 shadow-lg shadow-amber-500/20' : 'bg-slate-700')}`} />
              <span className="text-lg font-bold">
                {userData ? (userData.can_withdraw ? 'Active / Available' : 'Restricted (24h Cooldown)') : '—'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-2 font-mono">
              {cooldownTime ? cooldownTime : (userData ? 'Ready to request withdrawal' : 'Please select a user')}
            </p>
          </div>

          {/* Card 3: Main Global Operations */}
          <div className="bg-slate-900/40 backdrop-blur border border-slate-900 rounded-2xl p-6 hover:border-slate-800 transition-all">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block mb-4">
              Operations Center
            </span>
            <div className="flex flex-col gap-2.5">
              <button
                onClick={handleRunAdvancePayout}
                disabled={isLoading.advance || !selectedUserId}
                className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:hover:bg-cyan-600 text-slate-950 font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-cyan-900/20"
              >
                <Zap className="w-4 h-4" />
                {isLoading.advance ? 'Processing Batch...' : 'Run 10% Advance Payout'}
              </button>

              <button
                onClick={() => setIsWithdrawModalOpen(true)}
                disabled={!selectedUserId || !userData?.can_withdraw || userData?.withdrawable_balance <= 0}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-slate-950 font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-900/20"
              >
                <DollarSign className="w-4 h-4" />
                Request Withdrawal
              </button>
            </div>
          </div>

        </div>

        {/* Sales Table Section */}
        <section className="bg-slate-900/10 border border-slate-900 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-900 flex justify-between items-center bg-slate-950/40">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-cyan-400" />
              <h2 className="font-bold text-base">Affiliate Sales Ledger</h2>
            </div>
            <button
              onClick={() => {
                if (!selectedUserId) {
                  showToast('Please select a user first', 'error');
                  return;
                }
                setIsSaleModalOpen(true);
              }}
              disabled={!selectedUserId}
              className="bg-slate-900 border border-slate-800 hover:border-slate-700 disabled:opacity-40 text-xs font-semibold py-1.5 px-3 rounded-lg flex items-center gap-1.5 transition-all text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Custom Sale
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/20 border-b border-slate-900 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  <th className="px-6 py-3">Sale ID</th>
                  <th className="px-6 py-3">Brand</th>
                  <th className="px-6 py-3">Sale Earning</th>
                  <th className="px-6 py-3">Advance paid</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Disbursed Date</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-900/50">
                {sales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-500 italic">
                      {selectedUserId ? 'No sales found for this user' : 'Select a user to retrieve sales database'}
                    </td>
                  </tr>
                ) : (
                  sales.map(sale => (
                    <tr key={sale.id} className="hover:bg-slate-900/20 transition-all">
                      <td className="px-6 py-4 font-mono text-xs text-slate-500" title={sale.id}>
                        {sale.id.slice(0, 8)}…
                      </td>
                      <td className="px-6 py-4 font-medium text-slate-300">
                        {sale.brand_name}
                      </td>
                      <td className="px-6 py-4 font-bold text-emerald-400">
                        ₹{sale.earning.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 text-slate-400 font-medium">
                        {sale.advance_paid > 0 ? `₹${sale.advance_paid.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border
                          ${sale.status === 'pending' ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : ''}
                          ${sale.status === 'approved' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : ''}
                          ${sale.status === 'rejected' ? 'bg-rose-500/10 border-rose-500/30 text-rose-400' : ''}
                        `}>
                          <span className={`w-1.5 h-1.5 rounded-full current-color
                            ${sale.status === 'pending' ? 'bg-amber-400' : ''}
                            ${sale.status === 'approved' ? 'bg-emerald-400' : ''}
                            ${sale.status === 'rejected' ? 'bg-rose-400' : ''}
                          `} />
                          {sale.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-500 text-xs font-mono">
                        {formatDate(sale.created_at)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {sale.status === 'pending' ? (
                          <div className="inline-flex gap-2">
                            <button
                              onClick={() => handleReconcileSale(sale.id, 'approved')}
                              className="bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500 hover:text-slate-950 hover:border-transparent text-emerald-400 text-xs px-2.5 py-1 rounded-md transition-all font-semibold"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleReconcileSale(sale.id, 'rejected')}
                              className="bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500 hover:text-slate-950 hover:border-transparent text-rose-400 text-xs px-2.5 py-1 rounded-md transition-all font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-xs font-medium">Reconciled</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Transaction History Section */}
        <section className="bg-slate-900/10 border border-slate-900 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-900 flex justify-between items-center bg-slate-950/40">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <h2 className="font-bold text-base">Ledger & Transaction History</h2>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/20 border-b border-slate-900 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  <th className="px-6 py-3">Txn ID</th>
                  <th className="px-6 py-3">Type</th>
                  <th className="px-6 py-3">Ledger Amount</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Rel Sale ID</th>
                  <th className="px-6 py-3">Disbursed Date</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-900/50">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-500 italic">
                      {selectedUserId ? 'No transaction ledger entries logged' : 'Select user to display ledger'}
                    </td>
                  </tr>
                ) : (
                  transactions.map(txn => (
                    <tr key={txn.id} className="hover:bg-slate-900/20 transition-all">
                      <td className="px-6 py-4 font-mono text-xs text-slate-500" title={txn.id}>
                        {txn.id.slice(0, 8)}…
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider
                          ${txn.type === 'advance_payout' ? 'bg-indigo-500/10 border-indigo-500/20 text-indigo-400' : ''}
                          ${txn.type === 'final_adjustment' ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : ''}
                          ${txn.type === 'withdrawal' ? 'bg-amber-500/10 border-amber-500/20 text-amber-400' : ''}
                        `}>
                          {txn.type.replace('_', ' ')}
                        </span>
                      </td>
                      <td className={`px-6 py-4 font-bold text-base
                        ${txn.amount > 0 ? 'text-emerald-400' : 'text-rose-400'}
                      `}>
                        {txn.amount >= 0 ? `+₹${txn.amount.toFixed(2)}` : `-₹${Math.abs(txn.amount).toFixed(2)}`}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold border
                          ${txn.status === 'initiated' ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400' : ''}
                          ${txn.status === 'completed' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : ''}
                          ${['failed', 'cancelled', 'rejected'].includes(txn.status) ? 'bg-rose-500/10 border-rose-500/30 text-rose-400' : ''}
                        `}>
                          {txn.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-slate-500">
                        {txn.sale_id ? txn.sale_id.slice(0, 8) + '…' : '—'}
                      </td>
                      <td className="px-6 py-4 text-slate-500 text-xs font-mono">
                        {formatDate(txn.created_at)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {txn.type === 'withdrawal' && txn.status === 'initiated' ? (
                          <button
                            onClick={() => handleFailWithdrawal(txn.id)}
                            className="bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500 hover:text-slate-950 hover:border-transparent text-amber-400 text-xs px-2.5 py-1 rounded-md transition-all font-semibold flex items-center gap-1 ml-auto"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Simulate Fail
                          </button>
                        ) : (
                          <span className="text-slate-500 text-xs font-medium">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

      </main>

      {/* WITHDRAWAL REQUEST MODAL */}
      {isWithdrawModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-6 shadow-2xl animate-scale-up">
            <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-400" />
              Request Withdrawal
            </h3>
            <p className="text-xs text-slate-400 mb-6">
              Requests are processed in real-time. Minimum ₹0.01. Subject to 24h withdrawal rule lock.
            </p>

            <div className="flex flex-col gap-2 mb-6">
              <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Withdrawal Amount (₹)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-bold">₹</span>
                <input
                  type="number"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 pl-8 pr-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent font-medium"
                />
              </div>
              {userData && (
                <div className="flex justify-between items-center text-[10px] font-semibold text-slate-500 mt-1">
                  <span>Available: ₹{userData.withdrawable_balance.toFixed(2)}</span>
                  <button 
                    onClick={() => setWithdrawAmount(userData.withdrawable_balance.toFixed(2))}
                    className="text-cyan-400 hover:text-cyan-300"
                  >
                    Withdraw All
                  </button>
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setIsWithdrawModalOpen(false);
                  setWithdrawAmount('');
                }}
                className="flex-1 bg-slate-950 border border-slate-800 hover:bg-slate-900 text-slate-300 font-semibold py-2 px-4 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmWithdrawal}
                disabled={isLoading.withdraw}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold py-2 px-4 rounded-xl transition-all shadow-lg shadow-emerald-950/20 disabled:opacity-40"
              >
                {isLoading.withdraw ? 'Withdrawing...' : 'Withdraw'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE NEW SALE MODAL */}
      {isSaleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-6 shadow-2xl animate-scale-up">
            <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
              <Building className="w-5 h-5 text-cyan-400" />
              Create Custom Affiliate Sale
            </h3>
            <p className="text-xs text-slate-400 mb-6">
              Create a custom pending sale record for the active user. Earning must be positive.
            </p>

            <div className="flex flex-col gap-4 mb-6">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Target Brand Name
                </label>
                <select
                  value={newSaleBrandId}
                  onChange={(e) => setNewSaleBrandId(e.target.value)}
                  className="bg-slate-950 text-slate-200 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:border-transparent transition-all cursor-pointer"
                >
                  <option value="">Select a brand...</option>
                  {brands.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Sale Value / Earning (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-bold">₹</span>
                  <input
                    type="number"
                    value={newSaleEarning}
                    onChange={(e) => setNewSaleEarning(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 pl-8 pr-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:border-transparent font-medium"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setIsSaleModalOpen(false);
                  setNewSaleBrandId('');
                  setNewSaleEarning('');
                }}
                className="flex-1 bg-slate-950 border border-slate-800 hover:bg-slate-900 text-slate-300 font-semibold py-2 px-4 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmCreateSale}
                disabled={isLoading.createSale}
                className="flex-1 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold py-2 px-4 rounded-xl transition-all shadow-lg shadow-cyan-950/20 disabled:opacity-40"
              >
                {isLoading.createSale ? 'Creating...' : 'Create Sale'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="mt-16 text-center text-slate-600 text-xs">
        <p>User Payout Management System &bull; Built in React &amp; Tailwind &bull; &copy; {new Date().getFullYear()}</p>
      </footer>

    </div>
  );
}

export default App;
