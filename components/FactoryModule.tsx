import React, { useState, useEffect, useMemo } from 'react';
import { dataService } from '../services/dataService';
import { CustomerOrder, OrderStatus, AppConfig, User, getItemEffectiveStatus } from '../types';
import { getItemEffectiveQty, objList, plainText } from '../utils';
import { STATUS_CONFIG } from '../constants';
import { LanguageProvider, useLanguage } from '../contexts/LanguageContext';
import { LanguageToggle } from './LanguageToggle';
import { isLineMadeHere, madeCountRefusal } from '../shared/madeCountRules.js';

interface FactoryModuleProps {
  config: AppConfig;
  refreshKey?: number;
  currentUser: User;
}

const FactoryScreen: React.FC<FactoryModuleProps> = ({ config, refreshKey, currentUser }) => {
  // Fixed screen texts follow the language setting; stored data is shown as stored
  const { t, language } = useLanguage();
  const isAr = language === 'ar';
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [inventoryState, setInventoryState] = useState<any[]>([]);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [mfgInputs, setMfgInputs] = useState<Record<string, string>>({});
  const [mfgCompInputs, setMfgCompInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    fetchOrders();
  }, [refreshKey]);

  const fetchOrders = async () => {
    const [allOrders, allInv] = await Promise.all([
      dataService.getOrders(),
      dataService.getInventory()
    ]);
    setOrders(allOrders.filter(o => 
      [OrderStatus.WAITING_FACTORY, OrderStatus.MANUFACTURING].includes(o.status) ||
      (o.status === OrderStatus.WAITING_SUPPLIERS && objList<any>(o.items).some(i => ['WAITING_FACTORY', 'MANUFACTURING', 'MANUFACTURED'].includes(getItemEffectiveStatus(i))))
    ));
    setInventoryState(allInv);
  };

  const handleAction = async (id: string, next: 'start' | 'finish') => {
    setProcessingId(id);
    if (next === 'start') await dataService.startProduction(id);
    else await dataService.finishProduction(id);
    await fetchOrders();
    setProcessingId(null);
  };

  const handleRegisterMfg = async (orderId: string, itemId: string) => {
    const qtyStr = mfgInputs[`${orderId}-${itemId}`];
    if (!qtyStr) return;
    const qty = parseFloat(qtyStr);
    if (isNaN(qty) || qty <= 0) return;

    const order = orders.find(o => o.id === orderId);
    if (!order) return;
    const item = order.items.find(i => i.id === itemId);
    if (!item) return;

    setProcessingId(`${orderId}-${itemId}`);
    try {
      // Check if this manufacture completes the item AND if there are unconsumed components
      const target = getItemEffectiveQty(item);
      const current = item.manufacturedQty || 0;
      let confirmRelease = false;

      if (isLineMadeHere(item) && current + qty >= target) {
        const parts = Array.isArray(item.components) ? item.components : [];
        const hasUnconsumed = parts.some(c => c && (c.consumedQty || 0) < (c.quantity || 0));
        if (hasUnconsumed) {
          if (!confirm(t('factory.confirmRelease'))) {
             setProcessingId(null);
             return;
          }
          confirmRelease = true;
        }
      }

      // Auto-start production if still in STAGED status
      if (order.status === OrderStatus.WAITING_FACTORY) {
        await dataService.startProduction(orderId);
      }
      await dataService.registerManufacturing(orderId, itemId, qty, confirmRelease);
      setMfgInputs(prev => ({ ...prev, [`${orderId}-${itemId}`]: '' }));
      await fetchOrders();
    } catch (e: any) {
      alert(t('factory.registerFailed') + ' ' + e.message);
    } finally {
      setProcessingId(null);
    }
  };

  const handleConsumeComponent = async (orderId: string, itemId: string, compId: string) => {
    const compInputKey = `${orderId}-${itemId}-${compId}`;
    const qtyStr = mfgCompInputs[compInputKey];
    if (!qtyStr) return;
    const qty = parseFloat(qtyStr);
    if (isNaN(qty) || qty <= 0) return;

    const order = orders.find(o => o.id === orderId);
    if (!order) return;

    const part = order.items?.find(i => i?.id === itemId)?.components?.find(c => c?.id === compId);
    const isCancelled = String(part?.status || '').toUpperCase() === 'CANCELLED';

    setProcessingId(compInputKey);
    try {
      // Auto-start production if still in STAGED status (not for a cancelled part: the server refuses it and nothing may change)
      if (!isCancelled && order.status === OrderStatus.WAITING_FACTORY) {
        await dataService.startProduction(orderId);
      }
      await dataService.consumeFactoryComponent(orderId, itemId, compId, qty);
      setMfgCompInputs(prev => ({ ...prev, [compInputKey]: '' }));
      await fetchOrders();
    } catch (e: any) {
      alert(t('factory.consumeFailed') + ' ' + ((isAr && e.errorAr) || e.message));
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="mb-8 flex justify-between items-start gap-4">
          <div>
            <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">{t('factory.title')}</h3>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">{t('factory.subtitle')}</p>
          </div>
          <LanguageToggle />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orders.map(o => {
            const itemsInProcurementCount = objList<any>(o.items).filter(i => getItemEffectiveStatus(i) === 'WAITING_SUPPLIERS').length;
            const totalItems = objList(o.items).length;

            return (
            <div key={o.id} className="p-6 bg-slate-50 border border-slate-100 rounded-3xl group hover:border-blue-400 transition-all flex flex-col">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="font-mono text-xs font-black text-blue-600 uppercase flex items-center gap-2">
                    {o.internalOrderNumber}
                    {itemsInProcurementCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-sans text-[9px] uppercase tracking-normal border border-slate-300" title={t('factory.procurementTitle', { count: String(itemsInProcurementCount), total: String(totalItems) })}>
                        <i className="fa-solid fa-wrench mr-1"></i>
                        {itemsInProcurementCount}/{totalItems} {t('factory.inProcurement')}
                      </span>
                    )}
                  </div>
                  <div className="text-lg font-black text-slate-800 tracking-tight">{o.customerName}</div>
                </div>
                <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest border ${o.status === OrderStatus.MANUFACTURING ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-slate-400 border-slate-200'}`}>
                  {o.status === OrderStatus.MANUFACTURING ? t('factory.building') : t('factory.staged')}
                </span>
              </div>

              <div className="flex-1 mb-4 flex flex-col gap-2">
                <div className="text-[10px] font-black text-slate-800 uppercase tracking-widest border-b border-slate-200 pb-2 mb-2">{t('factory.productionLines')}</div>
                {objList<any>(o.items).map(item => { /* line-description fix: odd stored lines read safely */
                  const target = getItemEffectiveQty(item);
                  const current = item.manufacturedQty || 0;
                  const isComplete = current >= target;
                  const inputKey = `${o.id}-${item.id}`;
                  const isProcessingThis = processingId === inputKey;

                  return (
                    <div key={item.id} className="bg-white p-4 rounded-2xl border border-slate-100 flex flex-col gap-3">
                      <div className="flex justify-between items-start">
                        <div className="font-bold text-slate-700 text-sm">{plainText(item.description)}</div>
                        <div className="text-right">
                          <div className="text-[10px] font-black uppercase text-slate-400">{t('factory.target')}</div>
                          <div className="text-sm font-black text-slate-900">{target} <span className="text-[10px] font-bold text-slate-400">{plainText(item.unit)}</span></div>
                          {!isComplete && (
                            <div className="text-[9px] font-black text-amber-600 mt-0.5">{t('factory.remaining')}: {(target - current).toLocaleString()}</div>
                          )}
                        </div>
                      </div>

                      {/* Display Components (BoM) */}
                      {objList(item.components).length > 0 && (
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 mt-1">
                          <div className="text-[9px] font-black uppercase text-slate-400 tracking-widest mb-2 flex justify-between px-1">
                            <span>{t('factory.billOfMaterials')}</span>
                            <span>{t('factory.consumedQty')}</span>
                          </div>
                          <div className="space-y-1.5">
                            {objList<any>(item.components).map(comp => {
                              const compInputKey = `${o.id}-${item.id}-${comp.id}`;
                              const compAllocated = comp.quantity || 0;
                              const compConsumed = comp.consumedQty || 0;

                              // Find actual stock in inventory
                              const invItem = inventoryState.find(inv => inv.id === comp.inventoryItemId);
                              const actualStock = invItem ? (invItem.quantityInStock !== undefined ? invItem.quantityInStock : (invItem.quantity || 0)) : 0;

                              const compRemaining = Math.max(0, compAllocated - compConsumed);
                              const maxPossibleToConsume = Math.min(compRemaining, actualStock);
                              const compDone = compRemaining <= 0;
                              return (
                                <div key={comp.id} className={`flex justify-between items-center bg-white p-2 rounded-lg border shadow-sm ${compDone ? 'border-emerald-200 bg-emerald-50/30' : 'border-slate-100'}`}>
                                  <div className="flex-1 min-w-0 pr-2">
                                    <div className="font-bold text-slate-700 truncate text-xs">{plainText(comp.description)}</div>
                                    <div className="flex gap-2 text-[9px] font-mono mt-0.5">
                                      {comp.componentNumber && <span className="text-blue-600">{plainText(comp.componentNumber)}</span>}
                                      {comp.supplierPartNumber && <span className="text-amber-600">{plainText(comp.supplierPartNumber)}</span>}
                                    </div>
                                    <div className="text-[9px] mt-0.5">
                                      <span className="text-slate-400">{t('factory.allocated')}: {compAllocated.toLocaleString()}</span>
                                      <span className="mx-1 text-slate-300">·</span>
                                      <span className="text-blue-600">{t('factory.used')}: {compConsumed.toLocaleString()}</span>
                                      <span className="mx-1 text-slate-300">·</span>
                                      <span className={compDone ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>{t('factory.left')}: {compRemaining.toLocaleString()}</span>
                                      {!compDone && <span className={`${isAr ? 'mr-2' : 'ml-2'} font-black ${actualStock < compRemaining ? 'text-rose-500' : 'text-slate-500'}`}>({t('factory.stock')}: {actualStock.toLocaleString()})</span>}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 flex-none shrink-0">
                                    {!compDone ? (
                                      <>
                                        <input
                                          type="number"
                                          placeholder={t('factory.qtyPlaceholder')}
                                          min={0}
                                          max={maxPossibleToConsume}
                                          value={mfgCompInputs[compInputKey] || ''}
                                          onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            if (e.target.value === '' || isNaN(val)) {
                                              setMfgCompInputs(prev => ({ ...prev, [compInputKey]: e.target.value }));
                                            } else {
                                              const clamped = Math.min(val, maxPossibleToConsume);
                                              setMfgCompInputs(prev => ({ ...prev, [compInputKey]: String(clamped) }));
                                            }
                                          }}
                                          disabled={processingId === compInputKey || actualStock <= 0}
                                          className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-black text-right focus:border-blue-500 outline-none disabled:opacity-50"
                                        />
                                        <span className="text-[9px] text-slate-400 font-sans w-6">{plainText(comp.unit) || t('factory.defaultUnit')}</span>
                                        <button
                                          onClick={() => handleConsumeComponent(o.id, item.id, comp.id!)}
                                          disabled={processingId === compInputKey || !mfgCompInputs[compInputKey]}
                                          className="w-7 h-7 flex items-center justify-center bg-amber-500 text-white rounded-lg hover:bg-amber-600 disabled:opacity-50 transition-colors"
                                          title={t('factory.consumeTitle')}
                                        >
                                          {processingId === compInputKey ? <i className="fa-solid fa-spinner fa-spin text-[10px]"></i> : <i className="fa-solid fa-arrow-down text-[10px]"></i>}
                                        </button>
                                      </>
                                    ) : (
                                      <span className="text-[9px] font-black text-emerald-600 uppercase"><i className="fa-solid fa-check-double mr-1"></i>{t('factory.done')}</span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-3 pt-3 border-t border-slate-50">
                        <div className="flex-1">
                          <div className="text-[9px] font-black uppercase text-blue-600 mb-1">{t('factory.manufactured')}: {current} / {target} <span className="text-amber-600 ml-1">({t('factory.remaining')}: {(target - current).toLocaleString()})</span></div>
                          <div className="w-full bg-slate-100 rounded-full h-1.5">
                            <div className={`h-1.5 rounded-full ${isComplete ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${target > 0 ? Math.min(100, (current / target) * 100) : (isComplete ? 100 : 0)}%` }}></div>
                          </div>
                        </div>
                        {!isComplete && (madeCountRefusal(item, 1) ? (
                          <span className="text-[10px] font-bold text-slate-400">{t('factory.notMadeHere')}</span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              placeholder={t('factory.qtyPlaceholder')}
                              min={0}
                              max={target - current}
                              value={mfgInputs[inputKey] || ''}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                const maxAllowed = target - current;
                                if (e.target.value === '' || isNaN(val)) {
                                  setMfgInputs(p => ({ ...p, [inputKey]: e.target.value }));
                                } else {
                                  const clamped = Math.min(val, maxAllowed);
                                  setMfgInputs(p => ({ ...p, [inputKey]: String(clamped) }));
                                }
                              }}
                              className={`${isAr ? 'w-20' : 'w-16'} px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-black text-center focus:border-blue-500 outline-none`}
                            />
                            <button
                              onClick={() => handleRegisterMfg(o.id, item.id)}
                              disabled={isProcessingThis || !mfgInputs[inputKey]}
                              className="w-8 h-8 flex items-center justify-center bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
                            >
                              {isProcessingThis ? <i className="fa-solid fa-spinner fa-spin text-xs"></i> : <i className="fa-solid fa-check text-xs"></i>}
                            </button>
                          </div>
                        ))}
                        {isComplete && (
                          <div className="flex-none px-3 py-1 bg-emerald-50 text-emerald-600 rounded drop-shadow-sm text-[10px] font-black uppercase">
                            <i className="fa-solid fa-check-double mr-1"></i> {t('factory.done')}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-between items-center pt-4 border-t border-slate-200 mt-auto">
                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{objList(o.items).length} {t('factory.positions')}</div>
                {o.status === OrderStatus.WAITING_FACTORY && (
                  <button
                    onClick={() => handleAction(o.id, 'start')}
                    disabled={processingId === o.id}
                    className="px-6 py-3 bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase shadow-lg hover:bg-black transition-all"
                  >
                    {processingId === o.id ? <i className="fa-solid fa-spinner fa-spin"></i> : t('factory.releaseToFloor')}
                  </button>
                )}
                {o.status === OrderStatus.MANUFACTURING && (
                  <button
                    onClick={() => handleAction(o.id, 'finish')}
                    disabled={processingId === o.id}
                    className="px-6 py-3 bg-white text-rose-600 border border-rose-200 rounded-xl text-[10px] font-black uppercase shadow-sm hover:bg-rose-50 transition-all"
                    title={t('factory.forceTitle')}
                  >
                    {processingId === o.id ? <i className="fa-solid fa-spinner fa-spin"></i> : t('factory.forceFinalize')}
                  </button>
                )}
              </div>
            </div>
          )})}
          {orders.length === 0 && (
            <div className="md:col-span-2 p-20 text-center text-slate-300 italic font-black uppercase tracking-[0.3em] text-xs">{t('factory.noRuns')}</div>
          )}
        </div>
      </div>
    </div>
  );
};

export const FactoryModule: React.FC<FactoryModuleProps> = (props) => (
  <LanguageProvider pageId="factory">
    <FactoryScreen {...props} />
  </LanguageProvider>
);
