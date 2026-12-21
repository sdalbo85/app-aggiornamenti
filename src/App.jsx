import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2, Users, FileText, Trash2, Edit3,
  AlertTriangle, Check, BarChart2, Calendar, Search,
  Shield, WifiOff, Package, LogOut, Lock, Mail,
  UserCheck, Layers, ClipboardList, CheckCircle2, Clock,
  RotateCcw, Box, ChevronDown, ChevronUp, Download,
  Folder, FolderOpen, RefreshCw, Cloud, Gift
} from 'lucide-react';

const SUPABASE_URL = 'https://kzwnfaxucuhxaowisqpb.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_jFNMkXlQeH-50rJEWoKfEw_ebv3JcxN';

async function supabaseFetchAllStore() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/app_store?select=key,data,updated_at`, {
    method: 'GET',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json'
    }
  });
  if (!res.ok) throw new Error(`Errore lettura Supabase (${res.status})`);
  return await res.json();
}

async function supabaseUpsertKey(key, data) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/app_store?on_conflict=key`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ key, data, updated_at: new Date().toISOString() }])
  });
  if (!res.ok) throw new Error(`Errore salvataggio Supabase (${res.status})`);
}

function exportToExcelCSV(filename, headers, rows) {
  const escapeCell = (val) => {
    if (val === null || val === undefined) return '""';
    return `"${String(val).replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function toDateTimeLocal(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatDisplayDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function normalizeWarehouseName(raw) {
  let s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return '';
  s = s.replace(/^\d+\s*x\s+/i, '');
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s
      .replace(/^(?:supporto\s+completo\s*:\s*|campioni\s*:\s*|finitura\s*:\s*|categoria\s*:\s*|mazzetta\s+(?:di\s+)?)/i, '')
      .trim();
  }
  return s.replace(/\s+/g, ' ');
}

function matchItemNames(rawA, rawB) {
  const a = normalizeWarehouseName(rawA);
  const b = normalizeWarehouseName(rawB);
  if (!a || !b) return false;
  if (a === b) return true;
  const stem = (s) => s.replace(/(i|e|o|a)$/, '');
  const sa = stem(a);
  const sb = stem(b);
  if (sa.length >= 4 && sa === sb) return true;
  return false;
}

const DEFAULT_EQUIPMENT = ['Catalogo', 'Mazzetta Laccati', 'Vetri'];

function getCompanySupports(comp) {
  if (!comp) return DEFAULT_EQUIPMENT;
  if (Array.isArray(comp.standardEquipment) && comp.standardEquipment.length > 0) {
    return comp.standardEquipment;
  }
  return DEFAULT_EQUIPMENT;
}

function isContentItemApplicableForClient(item, clientObj, companyObj) {
  const linked = item?.linkedEquipment ? String(item.linkedEquipment).trim() : '';
  if (!linked) return true;
  if (!clientObj) return false;

  const compId = companyObj?.id;
  if (!compId) return false;
  const compCfg = clientObj.companyConfigs?.[compId];
  const clientSupports = compCfg?.customMaterials || compCfg?.fixedSupports;
  if (!clientSupports || typeof clientSupports !== 'object') return false;

  if (linked.includes('→')) {
    const [rawSupport, rawCategory] = linked.split('→').map((s) => s.trim());
    if (!rawSupport || !rawCategory) return false;
    const matchSupportKey = Object.keys(clientSupports).find(
      (k) => k.trim().toLowerCase() === rawSupport.toLowerCase()
    );
    if (!matchSupportKey) return false;
    const supportQty = Number(clientSupports[matchSupportKey]);
    if (isNaN(supportQty) || supportQty <= 0) return false;

    const catalogs = companyObj?.equipmentCatalogs;
    const catalogKey =
      catalogs &&
      Object.keys(catalogs).find((k) => k.trim().toLowerCase() === rawSupport.toLowerCase());
    const categories =
      catalogKey && Array.isArray(catalogs[catalogKey]?.categories)
        ? catalogs[catalogKey].categories
        : [];
    const catObj = categories.find(
      (cat) => (cat.name || '').trim().toLowerCase() === rawCategory.toLowerCase()
    );
    if (!catObj) return false;

    const finishes = Array.isArray(catObj.finishes) ? catObj.finishes : [];
    if (finishes.length === 0) return true;

    const detailsRoot = compCfg?.supportDetails;
    const detailsKey =
      detailsRoot &&
      Object.keys(detailsRoot).find((k) => k.trim().toLowerCase() === rawSupport.toLowerCase());
    const savedMap = detailsKey ? detailsRoot[detailsKey] : null;

    return finishes.some((f) =>
      savedMap && savedMap[f.id] !== undefined ? Boolean(savedMap[f.id]) : true
    );
  }

  const matchKey = Object.keys(clientSupports).find(
    (k) => k.trim().toLowerCase() === linked.toLowerCase()
  );
  if (!matchKey) return false;
  const qty = Number(clientSupports[matchKey]);
  return !isNaN(qty) && qty > 0;
}

function getClientFinishQty(compCfg, supportName, supportQty, finId) {
  const sQty = Math.max(0, Number(supportQty) || 0);
  if (sQty <= 0) return 0;

  const detailsRoot = compCfg?.supportDetails;
  const detailsKey =
    detailsRoot &&
    Object.keys(detailsRoot).find(
      (k) => k.trim().toLowerCase() === (supportName || '').trim().toLowerCase()
    );
  const savedMap = detailsKey ? detailsRoot[detailsKey] : null;

  if (savedMap && savedMap[finId] !== undefined) {
    const raw = savedMap[finId];
    if (typeof raw === 'boolean') {
      return raw ? sQty : 0;
    }
    const parsed = Number(raw);
    return isNaN(parsed) ? sQty : Math.max(0, Math.min(sQty, parsed));
  }

  return sQty;
}

function isCompanyCustomPricingForClient(clientObj, companyId) {
  if (!clientObj || !companyId) return false;
  const cfg = clientObj.companyConfigs?.[companyId];
  if (cfg?.customSupports && typeof cfg.customSupports === 'object') {
    const vals = Object.values(cfg.customSupports);
    if (vals.length > 0) {
      return vals.some(Boolean);
    }
  }
  if (cfg && (cfg.customPricing !== undefined || cfg.custom_pricing !== undefined)) {
    return Boolean(cfg.customPricing || cfg.custom_pricing);
  }
  if (clientObj.customPricingByCompany && clientObj.customPricingByCompany[companyId] !== undefined) {
    return Boolean(clientObj.customPricingByCompany[companyId]);
  }
  return Boolean(
    clientObj.customPricing ||
      clientObj.custom_pricing ||
      clientObj.listini_personalizzati
  );
}

function isSupportCustomForClient(clientObj, companyId, supportName) {
  if (!clientObj || !companyId || !supportName) return false;
  const cfg = clientObj.companyConfigs?.[companyId];
  const target = String(supportName).trim().toLowerCase();
  if (cfg?.customSupports && typeof cfg.customSupports === 'object') {
    const matchKey = Object.keys(cfg.customSupports).find(
      (k) => k.trim().toLowerCase() === target
    );
    if (matchKey !== undefined) {
      return Boolean(cfg.customSupports[matchKey]);
    }
    return false;
  }
  return isCompanyCustomPricingForClient(clientObj, companyId);
}

function isContentItemCustomForClient(item, clientObj, companyObj) {
  const linked = item?.linkedEquipment ? String(item.linkedEquipment).trim() : '';
  if (!linked || !clientObj || !companyObj?.id) return false;
  const supportName = linked.includes('→') ? linked.split('→')[0].trim() : linked;
  if (!supportName) return false;
  return isSupportCustomForClient(clientObj, companyObj.id, supportName);
}

function hasAnyCustomPricing(clientObj) {
  if (!clientObj) return false;
  const compIds = Array.isArray(clientObj.companyIds) ? clientObj.companyIds : [];
  if (compIds.some((cId) => isCompanyCustomPricingForClient(clientObj, cId))) {
    return true;
  }
  return Boolean(
    clientObj.customPricing ||
      clientObj.custom_pricing ||
      clientObj.listini_personalizzati
  );
}

const CLIENT_IMPORTANCE_TAGS = [
  {
    id: 'vip',
    label: '⭐ VIP',
    filterLabel: '⭐ VIP',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    activeClass: 'bg-amber-500 text-white border-amber-600'
  }
];

export default function App() {
  const [cloudStatus, setCloudStatus] = useState('connecting');
  const [cloudErrorMsg, setCloudErrorMsg] = useState('');
  const [isInitialCloudLoaded, setIsInitialCloudLoaded] = useState(false);
  const pendingWritesRef = useRef(0);
  const lastWriteTsRef = useRef(0);

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem('app_current_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [agents, setAgents] = useState([
    {
      id: 'ag_sede',
      name: 'Coordinatrice Ufficio',
      email: 'sede@agenziadalbo.it',
      password: 'admin',
      role: 'office'
    }
  ]);
  const [companies, setCompanies] = useState([]);
  const [updates, setUpdates] = useState([]);
  const [clients, setClients] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [warehouseItems, setWarehouseItems] = useState([]);
  const [missingReports, setMissingReports] = useState([]);
  const [christmasGifts, setChristmasGifts] = useState([]);

  const [activeCompanyId, setActiveCompanyId] = useState('');
  const [activeUpdateId, setActiveUpdateId] = useState('');
  const [activeAgentYear, setActiveAgentYear] = useState('all');

  const saveKeyToCloud = (key, data) => {
    pendingWritesRef.current += 1;
    lastWriteTsRef.current = Date.now();
    setCloudStatus('saving');
    supabaseUpsertKey(key, data)
      .then(() => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        if (pendingWritesRef.current === 0) setCloudStatus('synced');
      })
      .catch(() => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        setCloudStatus('error');
      });
  };

  const loadFromCloud = async (isFirstLoad = false) => {
    if (!isFirstLoad && (pendingWritesRef.current > 0 || Date.now() - lastWriteTsRef.current < 4000)) {
      return;
    }
    try {
      if (isFirstLoad) setCloudStatus('connecting');
      const rows = await supabaseFetchAllStore();
      if (!isFirstLoad && (pendingWritesRef.current > 0 || Date.now() - lastWriteTsRef.current < 4000)) {
        return;
      }
      const map = {};
      rows.forEach((r) => {
        map[r.key] = r.data;
      });

      if (Array.isArray(map.agents) && map.agents.length > 0) {
        setAgents(map.agents);
      } else if (isFirstLoad) {
        await supabaseUpsertKey('agents', [
          {
            id: 'ag_sede',
            name: 'Coordinatrice Ufficio',
            email: 'sede@agenziadalbo.it',
            password: 'admin',
            role: 'office'
          }
        ]);
      }

      if (Array.isArray(map.companies)) setCompanies(map.companies);
      if (Array.isArray(map.updates)) setUpdates(map.updates);
      if (Array.isArray(map.clients)) setClients(map.clients);
      if (Array.isArray(map.deliveries)) setDeliveries(map.deliveries);
      if (Array.isArray(map.warehouse)) setWarehouseItems(map.warehouse);
      if (Array.isArray(map.missing_reports)) setMissingReports(map.missing_reports);
      if (Array.isArray(map.christmas_gifts)) setChristmasGifts(map.christmas_gifts);

      setCloudStatus('synced');
      setCloudErrorMsg('');
      if (isFirstLoad) setIsInitialCloudLoaded(true);
    } catch {
      setCloudStatus('error');
      setCloudErrorMsg('Connessione al database in attesa: verifica la tabella app_store su Supabase.');
      if (isFirstLoad) setIsInitialCloudLoaded(true);
    }
  };

  useEffect(() => {
    loadFromCloud(true);
    const interval = setInterval(() => loadFromCloud(false), 10000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('app_current_user', JSON.stringify(currentUser));
    } catch {}
  }, [currentUser]);

  const updateAgentsCloud = (updater) => {
    setAgents((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('agents', next);
      return next;
    });
  };

  const updateCompaniesCloud = (updater) => {
    setCompanies((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('companies', next);
      return next;
    });
  };

  const updateUpdatesCloud = (updater) => {
    setUpdates((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('updates', next);
      return next;
    });
  };

  const updateClientsCloud = (updater) => {
    setClients((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('clients', next);
      return next;
    });
  };

  const handleUpdateClientTags = (clientId, nextTags) => {
    if (!currentUser || !clientId) return;
    updateClientsCloud((prev) =>
      prev.map((c) => (c.id === clientId ? { ...c, tags: nextTags } : c))
    );
  };

  const updateDeliveriesCloud = (updater) => {
    setDeliveries((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('deliveries', next);
      return next;
    });
  };

  const updateWarehouseCloud = (updater) => {
    setWarehouseItems((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('warehouse', next);
      return next;
    });
  };

  const updateMissingReportsCloud = (updater) => {
    setMissingReports((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('missing_reports', next);
      return next;
    });
  };

  const updateChristmasGiftsCloud = (updater) => {
    setChristmasGifts((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveKeyToCloud('christmas_gifts', next);
      return next;
    });
  };

  const handleSendMissingReport = (report) => {
    if (!currentUser || !report) return;
    updateMissingReportsCloud((prev) => [report, ...prev]);
  };

  const handleConfirmMissingReportDelivery = (reportId, deliveredIndices) => {
    if (!currentUser || !reportId || !Array.isArray(deliveredIndices) || deliveredIndices.length === 0) {
      return;
    }
    const nowIso = new Date().toISOString();
    const indexSet = new Set(deliveredIndices);
    const targetReport = missingReports.find((r) => r.id === reportId);

    if (targetReport) {
      const clientObj = clients.find((c) => c.id === targetReport.clientId) || null;
      const items = Array.isArray(targetReport.items) ? targetReport.items : [];
      const newlyDeliveredAdjustments = [];

      items.forEach((it, idx) => {
        if (!indexSet.has(idx) || it.delivered) return;
        const compId = it.companyId || targetReport.companyId || '';
        const targetName =
          it.type === 'finish' || it.finishName
            ? it.finishName
            : it.type === 'category' || (it.categoryName && it.type !== 'support')
            ? it.categoryName
            : it.supportName || it.name || '';
        if (!targetName) return;

        const qty = Math.max(1, Number(it.missingQty) || 1);
        const isCustom =
          Boolean(clientObj && compId && it.supportName) &&
          isSupportCustomForClient(clientObj, compId, it.supportName);

        newlyDeliveredAdjustments.push({
          companyId: compId,
          name: targetName,
          qty,
          isCustom
        });
      });

      if (newlyDeliveredAdjustments.length > 0) {
        updateWarehouseCloud((prev) =>
          prev.map((wItem) => {
            if (!wItem.name || !wItem.name.trim()) return wItem;
            let deltaStandard = 0;
            let deltaCustom = 0;
            newlyDeliveredAdjustments.forEach((adj) => {
              if (wItem.companyId && adj.companyId && wItem.companyId !== adj.companyId) return;
              if (matchItemNames(adj.name, wItem.name)) {
                if (adj.isCustom) {
                  deltaCustom -= adj.qty;
                } else {
                  deltaStandard -= adj.qty;
                }
              }
            });
            if (deltaStandard === 0 && deltaCustom === 0) return wItem;
            return {
              ...wItem,
              quantity: Math.max(0, (Number(wItem.quantity) || 0) + deltaStandard),
              customQuantity: Math.max(0, (Number(wItem.customQuantity) || 0) + deltaCustom),
              updatedAt: nowIso
            };
          })
        );
      }
    }

    updateMissingReportsCloud((prev) =>
      prev.map((rep) => {
        if (rep.id !== reportId) return rep;
        const items = Array.isArray(rep.items) ? rep.items : [];
        const updatedItems = items.map((it, idx) =>
          indexSet.has(idx)
            ? { ...it, delivered: true, deliveredAt: it.deliveredAt || nowIso }
            : it
        );
        const allDelivered =
          updatedItems.length > 0 && updatedItems.every((it) => Boolean(it.delivered));

        return {
          ...rep,
          items: updatedItems,
          status: allDelivered ? 'consegnato' : 'in_consegna',
          resolvedAt: allDelivered ? nowIso : rep.resolvedAt,
          lastPartialDeliveryAt: nowIso
        };
      })
    );
  };

  useEffect(() => {
    if (companies.length > 0 && (!activeCompanyId || !companies.find((c) => c.id === activeCompanyId))) {
      setActiveCompanyId(companies[0].id);
    } else if (companies.length === 0) {
      setActiveCompanyId('');
    }
  }, [companies, activeCompanyId]);

  useEffect(() => {
    if (activeCompanyId) {
      const companyUpdates = updates.filter((u) => {
        const updYear = String(u.year || new Date().getFullYear());
        return u.companyId === activeCompanyId && (activeAgentYear === 'all' || updYear === activeAgentYear);
      });
      if (companyUpdates.length > 0) {
        if (!companyUpdates.find((u) => u.id === activeUpdateId)) {
          setActiveUpdateId(companyUpdates[0].id);
        }
      } else {
        setActiveUpdateId('');
      }
    } else {
      setActiveUpdateId('');
    }
  }, [activeCompanyId, updates, activeUpdateId, activeAgentYear]);

  const handleLogin = (email, password) => {
    const userMatch = agents.find(
      (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.password === password
    );
    if (userMatch) {
      setCurrentUser(userMatch);
      return { success: true };
    }
    return { success: false, error: 'Email o password non corretti. Riprova.' };
  };

  const buildDefaultDeliveredMaterials = (
    updateObj,
    kitQuantity,
    customMatMap = null,
    clientObj = null,
    companyObj = null
  ) => {
    if (!updateObj || !Array.isArray(updateObj.contentItems) || updateObj.contentItems.length === 0) {
      return [];
    }
    const resolvedComp = companyObj || companies.find((c) => c.id === updateObj.companyId) || null;
    const applicableItems = clientObj
      ? updateObj.contentItems.filter((item) =>
          isContentItemApplicableForClient(item, clientObj, resolvedComp)
        )
      : updateObj.contentItems;

    return applicableItems.map((item) => {
      const unitQty = Number(item.qty) || 1;
      const customVal = customMatMap && customMatMap[item.name] !== undefined
        ? Number(customMatMap[item.name])
        : null;
      return {
        id: item.id,
        name: item.name,
        unitQty,
        linkedEquipment: item.linkedEquipment || '',
        deliveredQty: customVal !== null ? customVal : unitQty * Math.max(1, Number(kitQuantity) || 1)
      };
    });
  };

  const applyDeliveryToWarehouse = (
    companyId,
    updateObj,
    materialsList,
    kitQty,
    direction = -1,
    clientObj = null
  ) => {
    const safeKitQty = Math.max(1, Number(kitQty) || 1);
    const itemsToAdjust = [];
    const updContentItems = Array.isArray(updateObj?.contentItems) ? updateObj.contentItems : [];

    const isMaterialCustomForClient = (mat) => {
      if (!clientObj || !companyId) return false;
      const matched = updContentItems.find(
        (it) => (mat?.id && it.id === mat.id) || (mat?.name && it.name === mat.name)
      );
      const linked = mat?.linkedEquipment || matched?.linkedEquipment || '';
      if (!linked) return false;
      return isContentItemCustomForClient({ linkedEquipment: linked }, clientObj, { id: companyId });
    };

    if (Array.isArray(materialsList) && materialsList.length > 0) {
      materialsList.forEach((m) => {
        itemsToAdjust.push({
          name: m.name,
          qty: Number(m.deliveredQty) || 0,
          isCustom: isMaterialCustomForClient(m)
        });
      });
    } else if (updContentItems.length > 0) {
      updContentItems.forEach((it) => {
        itemsToAdjust.push({
          name: it.name,
          qty: (Number(it.qty) || 1) * safeKitQty,
          isCustom: isMaterialCustomForClient(it)
        });
      });
    }

    if (updateObj && updateObj.title) {
      const hasContentItems =
        updContentItems.length > 0 || (Array.isArray(materialsList) && materialsList.length > 0);
      const alreadyIncluded = itemsToAdjust.some((it) => matchItemNames(it.name, updateObj.title));
      const allCustom =
        hasContentItems
          ? itemsToAdjust.length > 0 && itemsToAdjust.every((it) => it.isCustom)
          : Boolean(clientObj && isCompanyCustomPricingForClient(clientObj, companyId));
      if (!alreadyIncluded) {
        itemsToAdjust.push({ name: updateObj.title, qty: safeKitQty, isCustom: allCustom });
      }
    }

    if (itemsToAdjust.length === 0) return;

    updateWarehouseCloud((prev) =>
      prev.map((wItem) => {
        if (!wItem.name || !wItem.name.trim()) return wItem;
        if (wItem.companyId && companyId && wItem.companyId !== companyId) return wItem;

        let deltaStandard = 0;
        let deltaCustom = 0;
        itemsToAdjust.forEach((adj) => {
          if (matchItemNames(adj.name, wItem.name)) {
            const delta = (Number(adj.qty) || 0) * direction;
            if (adj.isCustom) {
              deltaCustom += delta;
            } else {
              deltaStandard += delta;
            }
          }
        });

        if (deltaStandard === 0 && deltaCustom === 0) return wItem;
        return {
          ...wItem,
          quantity: Math.max(0, (Number(wItem.quantity) || 0) + deltaStandard),
          customQuantity: Math.max(0, (Number(wItem.customQuantity) || 0) + deltaCustom),
          updatedAt: new Date().toISOString()
        };
      })
    );
  };

  const handleToggleDelivery = (clientId, updateId, defaultTargetQty = 1) => {
    if (!currentUser) return;
    const existingIndex = deliveries.findIndex(
      (d) => d.clientId === clientId && d.updateId === updateId
    );
    const updateObj = updates.find((u) => u.id === updateId);
    const clientObj = clients.find((c) => c.id === clientId);

    if (existingIndex >= 0) {
      const existingRec = deliveries[existingIndex];
      const compId = existingRec.companyId || (updateObj ? updateObj.companyId : activeCompanyId);
      if (existingRec.skipWarehouseMode === 'per_support' || existingRec.skipWarehouseMode === 'customizable_only') {
        applyDeliveryToWarehouse(compId, updateObj, existingRec.deliveredMaterials, existingRec.quantity, +1, clientObj);
      } else if (!existingRec.skipWarehouse) {
        applyDeliveryToWarehouse(compId, updateObj, existingRec.deliveredMaterials, existingRec.quantity, +1, null);
      }
      const updated = [...deliveries];
      updated.splice(existingIndex, 1);
      updateDeliveriesCloud(updated);
    } else {
      const qty = Math.max(1, Number(defaultTargetQty) || 1);
      const compId = updateObj ? updateObj.companyId : activeCompanyId;
      const hasCustomSupports = isCompanyCustomPricingForClient(clientObj, compId);
      const mats = buildDefaultDeliveredMaterials(updateObj, qty, null, clientObj);
      const newRecord = {
        id: 'del_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        clientId,
        updateId,
        companyId: compId,
        agentId: currentUser.id,
        delivered: true,
        deliveredAt: new Date().toISOString(),
        quantity: qty,
        deliveredMaterials: mats,
        notes: '',
        alert: false,
        alertResolved: false,
        skipWarehouse: hasCustomSupports,
        skipWarehouseMode: 'per_support'
      };
      applyDeliveryToWarehouse(compId, updateObj, mats, qty, -1, clientObj);
      updateDeliveriesCloud((prev) => [...prev, newRecord]);
    }
  };

  const handleUpdateDeliveryDetails = (
    clientId,
    updateId,
    quantity,
    deliveredMaterials,
    notes,
    alert,
    customDateIso
  ) => {
    if (!currentUser) return;
    const existingIndex = deliveries.findIndex(
      (d) => d.clientId === clientId && d.updateId === updateId
    );
    const updateObj = updates.find((u) => u.id === updateId);
    const dateIso = customDateIso || new Date().toISOString();
    const safeQty = Math.max(1, Number(quantity) || 1);

    const clientObj = clients.find((c) => c.id === clientId);
    const compId = updateObj ? updateObj.companyId : activeCompanyId;
    const skipWarehouse = isCompanyCustomPricingForClient(clientObj, compId);
    const expectedQty = clientObj?.companyConfigs?.[compId]?.quantity
      ? Math.max(1, Number(clientObj.companyConfigs[compId].quantity))
      : 1;

    const finalMaterials =
      deliveredMaterials && deliveredMaterials.length > 0
        ? deliveredMaterials
        : buildDefaultDeliveredMaterials(updateObj, safeQty, null, clientObj);

    const hasMaterialQtyDiff = finalMaterials.some(
      (m) => Number(m.deliveredQty) !== (Number(m.unitQty) || 1) * expectedQty
    );
    const isQtyModified = safeQty !== expectedQty || hasMaterialQtyDiff;
    const effectiveAlert = !!alert || isQtyModified;

    const customMatSummary = hasMaterialQtyDiff
      ? finalMaterials.map((m) => `${m.deliveredQty}x ${m.name}`).join(', ')
      : '';
    const autoNote =
      isQtyModified && !notes?.trim()
        ? customMatSummary
          ? `Variazione quantità consegnata (${safeQty} kit: ${customMatSummary})`
          : `Variazione quantità kit: consegnati ${safeQty} invece di ${expectedQty}`
        : notes || '';

    if (existingIndex >= 0) {
      const updated = [...deliveries];
      const prevRec = updated[existingIndex];
      if (prevRec.skipWarehouseMode === 'per_support' || prevRec.skipWarehouseMode === 'customizable_only') {
        applyDeliveryToWarehouse(compId, updateObj, prevRec.deliveredMaterials, prevRec.quantity, +1, clientObj);
      } else if (!prevRec.skipWarehouse) {
        applyDeliveryToWarehouse(compId, updateObj, prevRec.deliveredMaterials, prevRec.quantity, +1, null);
      }
      applyDeliveryToWarehouse(compId, updateObj, finalMaterials, safeQty, -1, clientObj);

      updated[existingIndex] = {
        ...prevRec,
        delivered: true,
        quantity: safeQty,
        expectedQuantityAtDelivery: expectedQty,
        qtyVariationAlert: isQtyModified,
        deliveredMaterials: finalMaterials,
        notes: autoNote,
        alert: effectiveAlert,
        alertResolved: effectiveAlert ? false : prevRec.alertResolved,
        deliveredAt: dateIso,
        skipWarehouse,
        skipWarehouseMode: 'per_support'
      };
      updateDeliveriesCloud(updated);
    } else {
      const newRecord = {
        id: 'del_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        clientId,
        updateId,
        companyId: compId,
        agentId: currentUser.id,
        delivered: true,
        deliveredAt: dateIso,
        quantity: safeQty,
        expectedQuantityAtDelivery: expectedQty,
        qtyVariationAlert: isQtyModified,
        deliveredMaterials: finalMaterials,
        notes: autoNote,
        alert: effectiveAlert,
        alertResolved: false,
        skipWarehouse,
        skipWarehouseMode: 'per_support'
      };
      applyDeliveryToWarehouse(compId, updateObj, finalMaterials, safeQty, -1, clientObj);
      updateDeliveriesCloud((prev) => [...prev, newRecord]);
    }
  };

  if (!isInitialCloudLoaded) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center text-white p-4 space-y-3">
        <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin" />
        <p className="text-sm font-semibold">Connessione al Database Cloud Agenzia Dal Bo...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        cloudStatus={cloudStatus}
        cloudErrorMsg={cloudErrorMsg}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 font-sans flex flex-col">
      <header className="bg-slate-900 text-white shadow-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-3 flex justify-between items-center gap-2">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="bg-indigo-600 p-2 rounded-xl shadow-sm flex-shrink-0">
              <Building2 className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-base sm:text-lg leading-tight truncate">
                Agenti & Aggiornamenti
              </h1>
              <p className="text-xs text-slate-400 truncate">
                {currentUser.role === 'office'
                  ? 'Coordinamento Sede'
                  : `Agente: ${currentUser.name}`}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3 flex-shrink-0">
            <button
              type="button"
              onClick={() => loadFromCloud(false)}
              title="Aggiorna subito dal Cloud"
              className={`flex items-center space-x-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium ${
                cloudStatus === 'error'
                  ? 'bg-rose-900/70 text-rose-200 border border-rose-700'
                  : cloudStatus === 'saving'
                  ? 'bg-amber-900/70 text-amber-200 border border-amber-700'
                  : 'bg-emerald-900/60 text-emerald-300 border border-emerald-700'
              }`}
            >
              {cloudStatus === 'error' ? (
                <WifiOff className="w-3.5 h-3.5" />
              ) : cloudStatus === 'saving' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {cloudStatus === 'error'
                  ? 'Errore Cloud'
                  : cloudStatus === 'saving'
                  ? 'Salvataggio...'
                  : 'Cloud Sincronizzato'}
              </span>
            </button>

            <div className="flex items-center space-x-2 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700">
              <div className="text-xs text-right hidden sm:block">
                <div className="font-bold text-white">{currentUser.name}</div>
                <div className="text-[10px] text-indigo-400">
                  {currentUser.role === 'office' ? 'Sede / Admin' : 'Agente'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCurrentUser(null)}
                className="p-1.5 bg-rose-600/80 hover:bg-rose-600 text-white rounded-lg text-xs font-semibold flex items-center space-x-1"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Esci</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 py-4 sm:p-6">
        {currentUser.role === 'agent' ? (
          <AgentView
            currentUser={currentUser}
            companies={companies}
            activeCompanyId={activeCompanyId}
            setActiveCompanyId={setActiveCompanyId}
            updates={updates}
            activeUpdateId={activeUpdateId}
            setActiveUpdateId={setActiveUpdateId}
            activeYear={activeAgentYear}
            setActiveYear={setActiveAgentYear}
            clients={clients}
            deliveries={deliveries}
            onToggleDelivery={handleToggleDelivery}
            onUpdateDeliveryDetails={handleUpdateDeliveryDetails}
            onSendMissingReport={handleSendMissingReport}
            onUpdateClientTags={handleUpdateClientTags}
            missingReports={missingReports}
            onConfirmMissingReportDelivery={handleConfirmMissingReportDelivery}
            christmasGifts={christmasGifts}
            setChristmasGifts={updateChristmasGiftsCloud}
          />
        ) : (
          <OfficeView
            agents={agents}
            setAgents={updateAgentsCloud}
            companies={companies}
            setCompanies={updateCompaniesCloud}
            updates={updates}
            setUpdates={updateUpdatesCloud}
            clients={clients}
            setClients={updateClientsCloud}
            deliveries={deliveries}
            setDeliveries={updateDeliveriesCloud}
            warehouseItems={warehouseItems}
            setWarehouseItems={updateWarehouseCloud}
            missingReports={missingReports}
            setMissingReports={updateMissingReportsCloud}
            christmasGifts={christmasGifts}
            setChristmasGifts={updateChristmasGiftsCloud}
            onRestoreWarehouseFromDelivery={(del) => {
              const clObj = clients.find((c) => c.id === del.clientId);
              const updObj = updates.find((u) => u.id === del.updateId);
              const cId = del.companyId || (updObj ? updObj.companyId : '');
              if (del.skipWarehouseMode === 'per_support' || del.skipWarehouseMode === 'customizable_only') {
                applyDeliveryToWarehouse(cId, updObj, del.deliveredMaterials, del.quantity, +1, clObj);
                return;
              }
              const wasSkipped =
                del.skipWarehouse !== undefined
                  ? Boolean(del.skipWarehouse)
                  : isCompanyCustomPricingForClient(clObj, cId);
              if (wasSkipped) return;
              applyDeliveryToWarehouse(cId, updObj, del.deliveredMaterials, del.quantity, +1, null);
            }}
          />
        )}
      </main>
    </div>
  );
}

function LoginScreen({ onLogin, cloudStatus, cloudErrorMsg }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    const res = onLogin(email, password);
    if (!res.success) setError(res.error);
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl space-y-6 p-6 md:p-8">
        <div className="text-center space-y-2">
          <div className="bg-indigo-600 w-12 h-12 rounded-xl flex items-center justify-center mx-auto shadow-md">
            <Building2 className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Agenzia Dal Bo</h2>
          <p className="text-xs text-slate-500">
            Gestione Aggiornamenti & Coordinamento Rete Vendita
          </p>
        </div>

        {cloudErrorMsg && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-xl flex items-start">
            <AlertTriangle className="w-4 h-4 mr-2 flex-shrink-0 mt-0.5" />
            <span>{cloudErrorMsg}</span>
          </div>
        )}

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-xl flex items-center">
            <AlertTriangle className="w-4 h-4 mr-2 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
              Email Utente
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="email"
                required
                placeholder="nome@agenziadalbo.it"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl shadow-md"
          >
            Accedi
          </button>
        </form>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-center space-x-1.5 text-[11px] text-slate-400">
          <Cloud
            className={`w-3.5 h-3.5 ${
              cloudStatus === 'synced' ? 'text-emerald-500' : 'text-amber-500'
            }`}
          />
          <span>
            {cloudStatus === 'synced' ? 'Database Cloud Connesso' : 'Verifica connessione...'}
          </span>
        </div>
      </div>
    </div>
  );
}

function AgentView({
  currentUser,
  companies,
  activeCompanyId,
  setActiveCompanyId,
  updates,
  activeUpdateId,
  setActiveUpdateId,
  activeYear,
  setActiveYear,
  clients,
  deliveries,
  onToggleDelivery,
  onUpdateDeliveryDetails,
  onSendMissingReport,
  onUpdateClientTags,
  missingReports = [],
  onConfirmMissingReportDelivery,
  christmasGifts = [],
  setChristmasGifts
}) {
  const [agentTab, setAgentTab] = useState('clients'); // 'clients' | 'deliveries' | 'reintegri' | 'regali'
  const [giftsSearch, setGiftsSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewingClientId, setViewingClientId] = useState(null);
  const [inventorySearch, setInventorySearch] = useState('');

  // Stato tab "Reintegri da Consegnare"
  const [activeReintegroId, setActiveReintegroId] = useState(null);
  const [checkedReintegroItems, setCheckedReintegroItems] = useState({});
  const [reintegroSuccessBanner, setReintegroSuccessBanner] = useState('');

  const myPendingReintegri = useMemo(() => {
    return missingReports.filter(
      (rep) =>
        rep.status === 'in_consegna' &&
        (rep.agentId === currentUser.id || rep.agentName === currentUser.name)
    );
  }, [missingReports, currentUser]);

  // Stato tab "I Miei Clienti & Dotazioni"
  const [clientsTabSearch, setClientsTabSearch] = useState('');
  const [clientsTabCompanyFilter, setClientsTabCompanyFilter] = useState('');
  const [clientsTabTagFilter, setClientsTabTagFilter] = useState('');
  const [clientsTabCustomPricingFilter, setClientsTabCustomPricingFilter] = useState(false);
  const [selectedInventoryClientId, setSelectedInventoryClientId] = useState(null);
  const [expandedClientCats, setExpandedClientCats] = useState({});
  const [selectedMissingMap, setSelectedMissingMap] = useState({});
  const [missingNotes, setMissingNotes] = useState('');
  const [reportSentBanner, setReportSentBanner] = useState('');

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) || null,
    [companies, activeCompanyId]
  );

  const allMyClients = useMemo(() => {
    return clients
      .filter((c) => c.agentId === currentUser.id || c.agentId === currentUser.name)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it', { sensitivity: 'base' }));
  }, [clients, currentUser]);

  const currentGiftYear = String(new Date().getFullYear());

  const myGiftMap = useMemo(() => {
    const map = new Map();
    const list = Array.isArray(christmasGifts) ? christmasGifts : [];
    list
      .filter((g) => String(g?.year || currentGiftYear) === currentGiftYear)
      .forEach((g) => {
        if (!g?.clientId) return;
        const existing = map.get(g.clientId) || {
          premiumQty: 0,
          premiumDelivered: 0,
          standardQty: 0,
          standardDelivered: 0,
          notes: '',
          premiumDeliveredAt: null,
          standardDeliveredAt: null
        };
        if (g.premiumQty !== undefined || g.standardQty !== undefined) {
          existing.premiumQty = Math.max(0, Number(g.premiumQty) || 0);
          existing.premiumDelivered = Math.max(
            0,
            Math.min(existing.premiumQty, Number(g.premiumDelivered) || 0)
          );
          existing.standardQty = Math.max(0, Number(g.standardQty) || 0);
          existing.standardDelivered = Math.max(
            0,
            Math.min(existing.standardQty, Number(g.standardDelivered) || 0)
          );
          if (g.notes) existing.notes = g.notes;
          existing.premiumDeliveredAt = g.premiumDeliveredAt || null;
          existing.standardDeliveredAt = g.standardDeliveredAt || null;
        } else {
          const q = Math.max(1, Number(g.quantity) || 1);
          if ((g.giftType || 'standard') === 'premium') {
            existing.premiumQty += q;
            if (g.delivered) existing.premiumDelivered += q;
          } else {
            existing.standardQty += q;
            if (g.delivered) existing.standardDelivered += q;
          }
          if (g.notes && !existing.notes) existing.notes = g.notes;
        }
        map.set(g.clientId, existing);
      });
    return map;
  }, [christmasGifts, currentGiftYear]);

  const myGiftClients = useMemo(() => {
    return allMyClients
      .map((cl) => {
        const rec = myGiftMap.get(cl.id);
        if (!rec || (rec.premiumQty <= 0 && rec.standardQty <= 0)) return null;
        return { client: cl, gift: rec };
      })
      .filter(Boolean);
  }, [allMyClients, myGiftMap]);

  const pendingGiftClientsCount = useMemo(() => {
    return myGiftClients.filter(({ gift }) => {
      const premMissing = Math.max(0, gift.premiumQty - gift.premiumDelivered);
      const stdMissing = Math.max(0, gift.standardQty - gift.standardDelivered);
      return premMissing + stdMissing > 0;
    }).length;
  }, [myGiftClients]);

  const updateAgentClientGift = (clientId, updater) => {
    if (!setChristmasGifts || !clientId) return;
    const nowIso = new Date().toISOString();
    setChristmasGifts((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const current = myGiftMap.get(clientId) || {
        premiumQty: 0,
        premiumDelivered: 0,
        standardQty: 0,
        standardDelivered: 0,
        notes: '',
        premiumDeliveredAt: null,
        standardDeliveredAt: null
      };
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      const premQ = Math.max(0, Number(next.premiumQty) || 0);
      const premD = Math.max(0, Math.min(premQ, Number(next.premiumDelivered) || 0));
      const stdQ = Math.max(0, Number(next.standardQty) || 0);
      const stdD = Math.max(0, Math.min(stdQ, Number(next.standardDelivered) || 0));

      const filtered = list.filter(
        (g) => !(g?.clientId === clientId && String(g?.year || currentGiftYear) === currentGiftYear)
      );

      return [
        {
          id: `gift_${currentGiftYear}_${clientId}`,
          year: currentGiftYear,
          clientId,
          premiumQty: premQ,
          premiumDelivered: premD,
          standardQty: stdQ,
          standardDelivered: stdD,
          notes: String(next.notes || ''),
          premiumDeliveredAt: premD > 0 ? next.premiumDeliveredAt || nowIso : null,
          standardDeliveredAt: stdD > 0 ? next.standardDeliveredAt || nowIso : null,
          deliveredAt:
            premD >= premQ && stdD >= stdQ && premQ + stdQ > 0 ? nowIso : null,
          updatedAt: nowIso
        },
        ...filtered
      ];
    });
  };

  const filteredMyClients = useMemo(() => {
    const q = clientsTabSearch.trim().toLowerCase();
    return allMyClients.filter((c) => {
      const matchesQuery =
        !q ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.province || '').toLowerCase().includes(q);
      const matchesCompany =
        !clientsTabCompanyFilter ||
        (Array.isArray(c.companyIds) && c.companyIds.includes(clientsTabCompanyFilter));
      const matchesTag =
        !clientsTabTagFilter ||
        (Array.isArray(c.tags) && c.tags.includes(clientsTabTagFilter));
      const matchesCustomPricing =
        !clientsTabCustomPricingFilter || hasAnyCustomPricing(c);
      return matchesQuery && matchesCompany && matchesTag && matchesCustomPricing;
    });
  }, [
    allMyClients,
    clientsTabSearch,
    clientsTabCompanyFilter,
    clientsTabTagFilter,
    clientsTabCustomPricingFilter
  ]);

  const toggleMissingItem = (key, payload) => {
    setSelectedMissingMap((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = { ...payload, missingQty: payload.missingQty || 1 };
      }
      return next;
    });
  };

  const updateMissingItemQty = (key, delta, maxQty) => {
    setSelectedMissingMap((prev) => {
      const curr = prev[key];
      if (!curr) return prev;
      const nextQty = Math.max(1, Math.min(maxQty, (Number(curr.missingQty) || 1) + delta));
      return {
        ...prev,
        [key]: {
          ...curr,
          missingQty: nextQty
        }
      };
    });
  };

  const handleSubmitMissingReport = (clientObj) => {
    const rawItems = Object.values(selectedMissingMap);
    if (!clientObj || rawItems.length === 0 || !onSendMissingReport) return;

    const normalizedItems = rawItems.map((it) => {
      const missingQty = Math.max(1, Number(it.missingQty) || 1);
      const maxQty = Math.max(missingQty, Number(it.maxQty) || 1);
      const suffix = maxQty > 1 ? ` (su ${maxQty} in dotazione)` : '';
      const label =
        it.type === 'support'
          ? `${missingQty}x ${it.companyName} → ${it.supportName}${suffix || ' (Supporto completo)'}`
          : `${missingQty}x ${it.companyName} → ${it.supportName} → ${it.categoryName}: ${it.finishName}${suffix}`;
      return {
        ...it,
        missingQty,
        maxQty,
        label
      };
    });

    const totalMissingPieces = normalizedItems.reduce((sum, it) => sum + it.missingQty, 0);

    onSendMissingReport({
      id: 'miss_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      clientId: clientObj.id,
      clientName: clientObj.name,
      clientProvince: clientObj.province || '',
      agentId: currentUser.id,
      agentName: currentUser.name,
      createdAt: new Date().toISOString(),
      status: 'pending',
      notes: missingNotes.trim(),
      totalMissingPieces,
      items: normalizedItems
    });

    setSelectedMissingMap({});
    setMissingNotes('');
    setReportSentBanner(
      `Segnalazione inviata alla Sede (${normalizedItems.length} ${
        normalizedItems.length === 1 ? 'voce' : 'voci'
      }, ${totalMissingPieces} ${totalMissingPieces === 1 ? 'pezzo' : 'pezzi'})!`
    );
    setTimeout(() => setReportSentBanner(''), 4000);
  };

  const availableYears = useMemo(() => {
    const yearsSet = new Set();
    updates.forEach((u) => yearsSet.add(String(u.year || new Date().getFullYear())));
    return Array.from(yearsSet).sort((a, b) => Number(b) - Number(a));
  }, [updates]);

const agentClients = useMemo(() => {
    return clients
      .filter((c) => {
        const isAssigned = c.agentId === currentUser.id || c.agentId === currentUser.name;
        const handlesCompany = Array.isArray(c.companyIds) && c.companyIds.includes(activeCompanyId);
        const matchesSearch =
          !searchTerm.trim() ||
          c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          (c.province && c.province.toLowerCase().includes(searchTerm.toLowerCase()));
        return isAssigned && handlesCompany && matchesSearch;
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it', { sensitivity: 'base' }));
  }, [clients, currentUser, activeCompanyId, searchTerm]);

  const companyUpdates = useMemo(
    () =>
      updates.filter((u) => {
        const updYear = String(u.year || new Date().getFullYear());
        return u.companyId === activeCompanyId && (activeYear === 'all' || updYear === activeYear);
      }),
    [updates, activeCompanyId, activeYear]
  );

  const currentUpdate = useMemo(
    () => companyUpdates.find((u) => u.id === activeUpdateId) || companyUpdates[0] || null,
    [companyUpdates, activeUpdateId]
  );

  const completedCount = currentUpdate
    ? agentClients.filter((c) =>
        deliveries.some((d) => d.clientId === c.id && d.updateId === currentUpdate.id && d.delivered)
      ).length
    : 0;

  const progressPct =
    agentClients.length > 0 ? Math.round((completedCount / agentClients.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-3 min-w-0">
          <div className="bg-indigo-600 p-2.5 rounded-full text-white shadow-sm flex-shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-slate-900 text-base truncate">{currentUser.name}</h2>
            <p className="text-xs text-slate-400">
              I tuoi clienti assegnati e aggiornamenti da consegnare
            </p>
          </div>
        </div>

        <div className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 flex items-center space-x-2.5">
          <div className="text-right">
            <div className="text-[10px] text-slate-500 font-bold uppercase">Completamento</div>
            <div className="text-xs font-bold text-slate-800">
              {completedCount} / {agentClients.length} Clienti
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border-4 border-indigo-600 flex items-center justify-center text-xs font-bold text-indigo-600">
            {progressPct}%
          </div>
        </div>
      </div>

      {/* Selettore Tab superiore (mobile-friendly) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
        <button
          type="button"
          onClick={() => setAgentTab('clients')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            agentTab === 'clients'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">I Miei Clienti & Dotazioni</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
              agentTab === 'clients'
                ? 'bg-white/20 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {allMyClients.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setAgentTab('deliveries')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            agentTab === 'deliveries'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <ClipboardList className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">Consegne Aggiornamenti</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAgentTab('reintegri');
            setReintegroSuccessBanner('');
          }}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            agentTab === 'reintegri'
              ? 'bg-indigo-600 text-white shadow-sm'
              : myPendingReintegri.length > 0
              ? 'bg-amber-50/70 text-amber-900 hover:bg-amber-100/70'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Package className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">Reintegri da Consegnare</span>
          {myPendingReintegri.length > 0 && (
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                agentTab === 'reintegri'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-500 text-white'
              }`}
            >
              {myPendingReintegri.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setAgentTab('regali')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            agentTab === 'regali'
              ? 'bg-rose-600 text-white shadow-sm'
              : pendingGiftClientsCount > 0
              ? 'bg-rose-50/80 text-rose-800 hover:bg-rose-100/80'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Gift className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">Regali</span>
          {pendingGiftClientsCount > 0 && (
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                agentTab === 'regali'
                  ? 'bg-white/20 text-white'
                  : 'bg-rose-600 text-white'
              }`}
            >
              {pendingGiftClientsCount}
            </span>
          )}
        </button>
      </div>

      {agentTab === 'deliveries' && (
        <>
      <div className="space-y-2">
        <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
          1. Seleziona Azienda Mandante
        </h2>
        {companies.length === 0 ? (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-sm">
            Nessuna azienda disponibile. Attendi l'inserimento da parte della Sede.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {companies.map((comp) => {
              const isActive = comp.id === activeCompanyId;
              return (
                <button
                  key={comp.id}
                  onClick={() => setActiveCompanyId(comp.id)}
                  className={`p-3.5 rounded-xl border text-left font-semibold text-sm flex items-center justify-between ${
                    isActive
                      ? 'bg-slate-900 border-slate-900 text-white shadow-md'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{comp.name}</span>
                  {isActive && <Check className="w-4 h-4 text-emerald-400 flex-shrink-0 ml-1" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {activeCompanyId && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-4 space-y-3.5">
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            2. Seleziona Aggiornamento / Catalogo
          </h2>

          {availableYears.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setActiveYear('all')}
                className={`p-2.5 rounded-xl border text-left flex items-center justify-between ${
                  activeYear === 'all'
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <span className="font-bold text-xs">Tutti gli Anni</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/10">
                  {updates.filter((u) => u.companyId === activeCompanyId).length}
                </span>
              </button>

              {availableYears.map((yr) => {
                const countInYear = updates.filter(
                  (u) =>
                    u.companyId === activeCompanyId &&
                    String(u.year || new Date().getFullYear()) === yr
                ).length;
                const isSelected = activeYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setActiveYear(yr)}
                    className={`p-2.5 rounded-xl border text-left flex items-center justify-between ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-amber-50/60 border-amber-200 text-amber-950'
                    }`}
                  >
                    <span className="font-bold text-xs">Anno {yr}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/10">
                      {countInYear}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {companyUpdates.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-xl text-sm">
              Nessun aggiornamento attivo in questa cartella.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {companyUpdates.map((upd) => {
                  const isSelected = currentUpdate && upd.id === currentUpdate.id;
                  return (
                    <button
                      key={upd.id}
                      onClick={() => setActiveUpdateId(upd.id)}
                      className={`px-4 py-2.5 rounded-xl text-sm font-semibold border flex items-center space-x-2 ${
                        isSelected
                          ? 'bg-indigo-600 border-indigo-600 text-white shadow'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <FileText className="w-4 h-4" />
                      <span>{upd.title}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/10 font-bold">
                        {upd.year || new Date().getFullYear()}
                      </span>
                    </button>
                  );
                })}
              </div>

              {currentUpdate && (
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3.5">
                  <div className="text-xs font-bold text-indigo-950">
                    Contenuto Standard (1 Kit = {currentUpdate.title}):
                  </div>
                  {Array.isArray(currentUpdate.contentItems) &&
                  currentUpdate.contentItems.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {currentUpdate.contentItems.map((item) => (
                        <span
                          key={item.id}
                          className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-white text-indigo-700 border border-indigo-200 flex items-center gap-1"
                        >
                          <span>{item.qty}x {item.name}</span>
                          {item.linkedEquipment && (
                            <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-1 py-0.2 rounded font-bold">
                              🔗 {item.linkedEquipment}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-indigo-700/80 mt-0.5">Aggiornamento standard</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeCompanyId && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-800">3. Elenco Clienti da Servire</h2>
              <p className="text-xs text-slate-400">
                Spunta il cliente o apri i dettagli per modificare le quantità (invia alert automatico alla Sede)
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Cerca cliente o prov..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          {!currentUpdate ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              Seleziona un aggiornamento attivo per visualizzare i clienti.
            </div>
          ) : agentClients.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              Nessun cliente assegnato per questa azienda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agentClients.map((client) => {
                const delivery = deliveries.find(
                  (d) => d.clientId === client.id && d.updateId === currentUpdate.id && d.delivered
                );
                const compCfg = client.companyConfigs?.[activeCompanyId] || {};
                const defaultTargetQty = compCfg.quantity
                  ? Math.max(1, Number(compCfg.quantity) || 1)
                  : 1;
                const customMaterialsConfig = compCfg.customMaterials || null;

                return (
                  <ClientDeliveryRow
                    key={client.id}
                    client={client}
                    activeCompany={activeCompany}
                    currentUpdate={currentUpdate}
                    delivery={delivery}
                    defaultTargetQty={defaultTargetQty}
                    customMaterialsConfig={customMaterialsConfig}
                    onOpenInventory={() => {
                      setInventorySearch('');
                      setViewingClientId(client.id);
                    }}
                    onToggle={() => onToggleDelivery(client.id, currentUpdate.id, defaultTargetQty)}
                    onSaveDetails={(qty, deliveredMaterials, notes, alert, dateIso) =>
                      onUpdateDeliveryDetails(
                        client.id,
                        currentUpdate.id,
                        qty,
                        deliveredMaterials,
                        notes,
                        alert,
                        dateIso
                      )
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pop-up mobile-friendly Inventario Fisico / Dotazione Cliente */}
      {viewingClientId && activeCompany && (() => {
        const invClient = clients.find((c) => c.id === viewingClientId);
        if (!invClient) return null;
        const cfg = invClient.companyConfigs?.[activeCompany.id] || {};
        const custom = cfg.customMaterials || cfg.fixedSupports || {};
        const supports =
          Array.isArray(activeCompany.standardEquipment) && activeCompany.standardEquipment.length > 0
            ? activeCompany.standardEquipment
            : ['Catalogo', 'Mazzetta Laccati', 'Vetri'];
        const q = inventorySearch.trim().toLowerCase();

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setViewingClientId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-white">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                    <h3 className="font-bold text-sm text-slate-900 truncate">
                      Dotazione: {invClient.name}
                    </h3>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {activeCompany.name} • Prov. {invClient.province || '-'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingClientId(null)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold transition-colors"
                  title="Chiudi"
                  aria-label="Chiudi"
                >
                  ×
                </button>
              </div>

              {/* Barra di ricerca rapida finiture/colori */}
              <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-100">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cerca finitura o colore (es. Bianco, Rovere, Grigio)..."
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                    className="w-full pl-8 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {inventorySearch && (
                    <button
                      type="button"
                      onClick={() => setInventorySearch('')}
                      className="absolute right-2.5 top-1.5 text-slate-400 hover:text-slate-700 font-bold text-sm"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              {/* Corpo inventario */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 bg-slate-50/40">
                {supports.map((supportName) => {
                  const supportQty =
                    custom[supportName] !== undefined
                      ? Number(custom[supportName])
                      : cfg.quantity !== undefined
                      ? Number(cfg.quantity)
                      : 1;
                  const categories = Array.isArray(
                    activeCompany?.equipmentCatalogs?.[supportName]?.categories
                  )
                    ? activeCompany.equipmentCatalogs[supportName].categories
                    : [];

                  const savedMap = cfg.supportDetails?.[supportName] || null;
                  const isFinishActive = (finId) => {
                    if (supportQty <= 0) return false;
                    if (savedMap && savedMap[finId] !== undefined) return Boolean(savedMap[finId]);
                    return true;
                  };

                  const totalFinishes = categories.reduce(
                    (sum, cat) => sum + (Array.isArray(cat.finishes) ? cat.finishes.length : 0),
                    0
                  );
                  const activeFinishesCount =
                    supportQty <= 0
                      ? 0
                      : categories.reduce(
                          (sum, cat) =>
                            sum +
                            (Array.isArray(cat.finishes)
                              ? cat.finishes.filter((f) => isFinishActive(f.id)).length
                              : 0),
                          0
                        );

                  // Se c'è una ricerca attiva, filtra le categorie/finiture corrispondenti
                  const matchingCategories = categories
                    .map((cat) => {
                      const fins = Array.isArray(cat.finishes) ? cat.finishes : [];
                      const activeFins = fins.filter((f) => isFinishActive(f.id));
                      const catMatches = !q || (cat.name || '').toLowerCase().includes(q);
                      const filteredActiveFins = catMatches
                        ? activeFins
                        : activeFins.filter((f) => (f.name || '').toLowerCase().includes(q));
                      return {
                        cat,
                        totalInCat: fins.length,
                        activeCountInCat: activeFins.length,
                        filteredActiveFins
                      };
                    })
                    .filter((entry) => !q || entry.filteredActiveFins.length > 0);

                  if (
                    q &&
                    !supportName.toLowerCase().includes(q) &&
                    matchingCategories.length === 0
                  ) {
                    return null;
                  }

                  return (
                    <div
                      key={supportName}
                      className={`p-3 rounded-xl border space-y-2 ${
                        supportQty > 0
                          ? 'bg-white border-slate-200 shadow-2xs'
                          : 'bg-slate-100/70 border-slate-200 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border flex-shrink-0 ${
                              supportQty > 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-600 border-rose-200'
                            }`}
                          >
                            {supportQty > 0 ? `${supportQty}x` : 'Assente'}
                          </span>
                          <span
                            className={`text-xs font-bold truncate ${
                              supportQty > 0 ? 'text-slate-900' : 'text-slate-400 line-through'
                            }`}
                          >
                            {supportName}
                          </span>
                        </div>
                        {totalFinishes > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 flex-shrink-0">
                            {activeFinishesCount}/{totalFinishes} finiture
                          </span>
                        )}
                      </div>

                      {categories.length > 0 && (
                        <div className="space-y-2 pt-1.5 border-t border-slate-100">
                          {supportQty <= 0 ? (
                            <p className="text-[11px] text-rose-600 italic">
                              Supporto non presente in showroom.
                            </p>
                          ) : matchingCategories.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">
                              Nessuna finitura presente corrispondente a "{inventorySearch}".
                            </p>
                          ) : (
                            matchingCategories.map(
                              ({ cat, totalInCat, activeCountInCat, filteredActiveFins }) => (
                                <div
                                  key={cat.id}
                                  className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/80 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-slate-700">{cat.name}</span>
                                    <span className="text-[10px] font-semibold text-slate-500">
                                      {activeCountInCat}/{totalInCat} presenti
                                    </span>
                                  </div>
                                  {filteredActiveFins.length === 0 ? (
                                    <p className="text-[10px] text-slate-400 italic">
                                      Nessuna finitura presente in questa categoria
                                    </p>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {filteredActiveFins.map((f) => (
                                        <span
                                          key={f.id}
                                          className="text-[10px] bg-white text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded font-semibold"
                                        >
                                          ✓ {f.name}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewingClientId(null)}
                  className="w-full sm:w-auto px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors"
                >
                  Chiudi
                </button>
              </div>
            </div>
          </div>
        );
      })()}
        </>
      )}

      {agentTab === 'clients' && (() => {
        const selectedClient = selectedInventoryClientId
          ? allMyClients.find((c) => c.id === selectedInventoryClientId) || null
          : null;
        const missingCount = Object.keys(selectedMissingMap).length;

        if (!selectedClient) {
          return (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    I Miei Clienti & Dotazioni ({filteredMyClients.length}
                    {filteredMyClients.length !== allMyClients.length ? ` su ${allMyClients.length}` : ''})
                  </h2>
                  <p className="text-xs text-slate-400">
                    Seleziona un cliente per consultare la dotazione completa e segnalare eventuali materiali mancanti alla Sede
                  </p>
                </div>
              </div>

              {/* Barra ricerca rapida e filtro azienda */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="relative sm:col-span-7">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cerca per nome cliente o provincia..."
                    value={clientsTabSearch}
                    onChange={(e) => setClientsTabSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <select
                  value={clientsTabCompanyFilter}
                  onChange={(e) => setClientsTabCompanyFilter(e.target.value)}
                  className="sm:col-span-5 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
                >
                  <option value="">Tutte le Aziende</option>
                  {companies.map((comp) => (
                    <option key={comp.id} value={comp.id}>
                      Azienda: {comp.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Barra scorciatoie simboli / importanza */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setClientsTabTagFilter('');
                    setClientsTabCustomPricingFilter(false);
                  }}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    !clientsTabTagFilter && !clientsTabCustomPricingFilter
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Tutti ({allMyClients.length})
                </button>
                {CLIENT_IMPORTANCE_TAGS.map((tag) => {
                  const count = allMyClients.filter(
                    (c) => Array.isArray(c.tags) && c.tags.includes(tag.id)
                  ).length;
                  const isActive = clientsTabTagFilter === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => setClientsTabTagFilter(isActive ? '' : tag.id)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                        isActive
                          ? tag.activeClass
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tag.filterLabel || tag.label} ({count})
                    </button>
                  );
                })}
                {(() => {
                  const customCount = allMyClients.filter((c) => hasAnyCustomPricing(c)).length;
                  return (
                    <button
                      type="button"
                      onClick={() => setClientsTabCustomPricingFilter((prev) => !prev)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                        clientsTabCustomPricingFilter
                          ? 'bg-purple-600 text-white border-purple-700'
                          : 'bg-white text-purple-700 border-purple-200 hover:bg-purple-50'
                      }`}
                    >
                      Personalizzati ({customCount})
                    </button>
                  );
                })()}
              </div>

              {filteredMyClients.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-sm">
                  {allMyClients.length === 0
                    ? 'Nessun cliente assegnato al tuo account.'
                    : 'Nessun cliente corrisponde ai filtri di ricerca.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredMyClients.map((cl) => {
                    const clCompIds = Array.isArray(cl.companyIds) ? cl.companyIds : [];
                    return (
                      <button
                        key={cl.id}
                        type="button"
                        onClick={() => {
                          setSelectedInventoryClientId(cl.id);
                          setExpandedClientCats({});
                          setSelectedMissingMap({});
                          setMissingNotes('');
                          setReportSentBanner('');
                        }}
                        className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 transition-all space-y-2 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-sm text-slate-900 truncate">
                                {cl.name}
                              </span>
                              {Array.isArray(cl.tags) &&
                                cl.tags.map((tId) => {
                                  const tagDef = CLIENT_IMPORTANCE_TAGS.find(
                                    (t) => t.id === tId || t.label === tId
                                  );
                                  if (!tagDef) return null;
                                  return (
                                    <span
                                      key={tagDef.id}
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${tagDef.badgeClass}`}
                                    >
                                      {tagDef.label}
                                    </span>
                                  );
                                })}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Provincia: <strong className="text-slate-700">{cl.province || '-'}</strong>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg border border-indigo-100 flex-shrink-0">
                            Apri Dotazione →
                          </span>
                        </div>

                        {clCompIds.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {clCompIds.map((cId) => {
                              const compObj = companies.find((co) => co.id === cId);
                              if (!compObj) return null;
                              const cfg = cl.companyConfigs?.[cId] || {};
                              const isCustom = isCompanyCustomPricingForClient(cl, cId);
                              const baseQty = cfg.quantity ? Math.max(1, Number(cfg.quantity) || 1) : 1;
                              const badgeTxt = `${compObj.name}: ${baseQty} kit${isCustom ? ' · Pers.' : ''}`;
                              return (
                                <span
                                  key={cId}
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                                    isCustom
                                      ? 'bg-purple-50 text-purple-800 border-purple-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {badgeTxt}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        // Scheda dettagliata del cliente selezionato con spunta "Mancante / Da reintegrare"
        const selectedCompanyIds = Array.isArray(selectedClient.companyIds)
          ? selectedClient.companyIds
          : [];
        const selectedClientTags = Array.isArray(selectedClient.tags) ? selectedClient.tags : [];

        return (
          <div className="space-y-4 pb-44 sm:pb-36">
            {/* Intestazione Scheda Cliente */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedInventoryClientId(null);
                      setSelectedMissingMap({});
                      setMissingNotes('');
                      setReportSentBanner('');
                    }}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors flex-shrink-0"
                  >
                    ← Indietro
                  </button>
                  <div className="min-w-0">
                    <h2 className="font-bold text-base text-slate-900 truncate">
                      {selectedClient.name}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Prov. <strong className="text-slate-700">{selectedClient.province || '-'}</strong> •{' '}
                      {selectedCompanyIds.length}{' '}
                      {selectedCompanyIds.length === 1 ? 'azienda trattata' : 'aziende trattate'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Simboli / Tag di importanza modificabili direttamente dall'agente */}
              <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 mr-1">
                  Simboli / Importanza:
                </span>
                {CLIENT_IMPORTANCE_TAGS.map((tag) => {
                  const isActive = selectedClientTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => {
                        if (!onUpdateClientTags) return;
                        const nextTags = isActive
                          ? selectedClientTags.filter((id) => id !== tag.id)
                          : [...selectedClientTags, tag.id];
                        onUpdateClientTags(selectedClient.id, nextTags);
                      }}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                        isActive
                          ? tag.activeClass
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {reportSentBanner && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{reportSentBanner}</span>
              </div>
            )}

            {selectedCompanyIds.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
                Nessuna azienda associata a questo cliente.
              </div>
            ) : (
              selectedCompanyIds.map((compId) => {
                const comp = companies.find((co) => co.id === compId);
                if (!comp) return null;
                const cfg = selectedClient.companyConfigs?.[compId] || {};
                const custom = cfg.customMaterials || cfg.fixedSupports || {};
                const allSupports =
                  Array.isArray(comp.standardEquipment) && comp.standardEquipment.length > 0
                    ? comp.standardEquipment
                    : ['Catalogo', 'Mazzetta Laccati', 'Vetri'];

                const possessedSupports = allSupports.filter((sName) => {
                  const qty =
                    custom[sName] !== undefined
                      ? Number(custom[sName])
                      : cfg.quantity !== undefined
                      ? Number(cfg.quantity)
                      : 1;
                  return qty > 0;
                });

                return (
                  <div
                    key={compId}
                    className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm">{comp.name}</span>
                        {comp.code && (
                          <span className="text-[10px] bg-white/15 text-white px-1.5 py-0.5 rounded font-semibold uppercase">
                            {comp.code}
                          </span>
                        )}
                        {isCompanyCustomPricingForClient(selectedClient, compId) && (
                          <span className="text-[10px] bg-purple-500/80 text-white px-2 py-0.5 rounded-full font-bold">
                            Pers. (no magazzino)
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-300 font-semibold">
                        {possessedSupports.length}{' '}
                        {possessedSupports.length === 1 ? 'supporto attivo' : 'supporti attivi'}
                      </span>
                    </div>

                    <div className="p-3.5 sm:p-4 space-y-3">
                      {possessedSupports.length === 0 ? (
                        <div className="text-xs text-slate-400 italic py-2">
                          Nessun supporto fisso registrato in possesso per questa azienda.
                        </div>
                      ) : (
                        possessedSupports.map((supportName) => {
                          const supportQty =
                            custom[supportName] !== undefined
                              ? Number(custom[supportName])
                              : cfg.quantity !== undefined
                              ? Number(cfg.quantity)
                              : 1;

                          const supMissingKey = `sup::${compId}::${supportName}`;
                          const supMissingEntry = selectedMissingMap[supMissingKey];
                          const isSupMissing = Boolean(supMissingEntry);

                          const categories = Array.isArray(
                            comp?.equipmentCatalogs?.[supportName]?.categories
                          )
                            ? comp.equipmentCatalogs[supportName].categories
                            : [];

                          return (
                            <div
                              key={supportName}
                              className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                                isSupMissing
                                  ? 'bg-rose-50/50 border-rose-300'
                                  : 'bg-slate-50/70 border-slate-200'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0">
                                    {supportQty}x
                                  </span>
                                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                    {supportName}
                                  </span>
                                </div>

                                <div className="flex items-center flex-wrap gap-1.5">
                                  <label
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                                      isSupMissing
                                        ? 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-white text-slate-700 border-slate-300 hover:border-rose-400'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSupMissing}
                                      onChange={() =>
                                        toggleMissingItem(supMissingKey, {
                                          companyId: compId,
                                          companyName: comp.name,
                                          type: 'support',
                                          supportName,
                                          missingQty: 1,
                                          maxQty: supportQty,
                                          label: `${comp.name} → ${supportName} (Supporto completo)`
                                        })
                                      }
                                      className="rounded text-rose-600 focus:ring-rose-500"
                                    />
                                    <span>Mancante / Da reintegrare</span>
                                  </label>

                                  {isSupMissing && supportQty > 1 && (
                                    <div className="inline-flex items-center bg-white border border-rose-300 rounded-lg overflow-hidden text-xs">
                                      <button
                                        type="button"
                                        onClick={() => updateMissingItemQty(supMissingKey, -1, supportQty)}
                                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold"
                                        title="Diminuisci pezzi mancanti"
                                      >
                                        -
                                      </button>
                                      <span className="px-2 font-black text-rose-800 text-[11px]">
                                        {supMissingEntry.missingQty || 1}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => updateMissingItemQty(supMissingKey, 1, supportQty)}
                                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold"
                                        title="Aumenta pezzi mancanti"
                                      >
                                        +
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Categorie espandibili del campionario con finiture attive */}
                              {categories.length > 0 && (
                                <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                                  {categories.map((cat) => {
                                    const allFins = Array.isArray(cat.finishes) ? cat.finishes : [];
                                    const activeFins = allFins.filter(
                                      (f) => getClientFinishQty(cfg, supportName, supportQty, f.id) > 0
                                    );
                                    if (activeFins.length === 0) return null;

                                    const catExpandKey = `${compId}::${supportName}::${cat.id}`;
                                    const isCatOpen = Boolean(expandedClientCats[catExpandKey]);
                                    const missingInCatCount = activeFins.filter((f) =>
                                      Boolean(
                                        selectedMissingMap[
                                          `fin::${compId}::${supportName}::${cat.id}::${f.id}`
                                        ]
                                      )
                                    ).length;

                                    return (
                                      <div
                                        key={cat.id}
                                        className="bg-white rounded-lg border border-slate-200 overflow-hidden"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedClientCats((prev) => ({
                                              ...prev,
                                              [catExpandKey]: !prev[catExpandKey]
                                            }))
                                          }
                                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span className="font-bold text-xs text-slate-800 truncate">
                                              {cat.name}
                                            </span>
                                            <span className="text-[10px] bg-slate-100 text-slate-600 font-semibold px-2 py-0.5 rounded-full">
                                              {activeFins.length} {activeFins.length === 1 ? 'finitura' : 'finiture'}
                                            </span>
                                            {missingInCatCount > 0 && (
                                              <span className="text-[10px] bg-rose-100 text-rose-700 font-bold px-2 py-0.5 rounded-full border border-rose-200">
                                                {missingInCatCount} da reintegrare
                                              </span>
                                            )}
                                          </div>
                                          <span className="text-[11px] font-semibold text-indigo-600 inline-flex items-center gap-1 flex-shrink-0">
                                            <span>{isCatOpen ? 'Chiudi' : 'Vedi finiture'}</span>
                                            {isCatOpen ? (
                                              <ChevronUp className="w-3.5 h-3.5" />
                                            ) : (
                                              <ChevronDown className="w-3.5 h-3.5" />
                                            )}
                                          </span>
                                        </button>

                                        {isCatOpen && (
                                          <div className="px-3 pb-2.5 pt-2 border-t border-slate-100 bg-slate-50/50 space-y-1.5">
                                            {activeFins.map((fin) => {
                                              const finQty = getClientFinishQty(
                                                cfg,
                                                supportName,
                                                supportQty,
                                                fin.id
                                              );
                                              const finKey = `fin::${compId}::${supportName}::${cat.id}::${fin.id}`;
                                              const finMissingEntry = selectedMissingMap[finKey];
                                              const isFinMissing = Boolean(finMissingEntry);
                                              return (
                                                <div
                                                  key={fin.id}
                                                  className={`px-2.5 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 transition-colors ${
                                                    isFinMissing
                                                      ? 'bg-rose-50 border-rose-300'
                                                      : 'bg-white border-slate-200'
                                                  }`}
                                                >
                                                  <div className="flex items-center gap-1.5 min-w-0">
                                                    {finQty > 1 && (
                                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0">
                                                        {finQty}x
                                                      </span>
                                                    )}
                                                    <span className="text-xs font-semibold text-slate-800 truncate">
                                                      {fin.name}
                                                    </span>
                                                  </div>

                                                  <div className="flex items-center gap-1.5 flex-shrink-0">
                                                    <label
                                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer ${
                                                        isFinMissing
                                                          ? 'bg-rose-600 text-white border-rose-600'
                                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-rose-300'
                                                      }`}
                                                    >
                                                      <input
                                                        type="checkbox"
                                                        checked={isFinMissing}
                                                        onChange={() =>
                                                          toggleMissingItem(finKey, {
                                                            companyId: compId,
                                                            companyName: comp.name,
                                                            type: 'finish',
                                                            supportName,
                                                            categoryId: cat.id,
                                                            categoryName: cat.name,
                                                            finishId: fin.id,
                                                            finishName: fin.name,
                                                            missingQty: 1,
                                                            maxQty: finQty,
                                                            label: `${comp.name} → ${supportName} → ${cat.name}: ${fin.name}`
                                                          })
                                                        }
                                                        className="rounded text-rose-600 focus:ring-rose-500"
                                                      />
                                                      <span>Mancante / Da reintegrare</span>
                                                    </label>

                                                    {isFinMissing && finQty > 1 && (
                                                      <div className="inline-flex items-center bg-white border border-rose-300 rounded-md overflow-hidden text-[11px]">
                                                        <button
                                                          type="button"
                                                          onClick={() => updateMissingItemQty(finKey, -1, finQty)}
                                                          className="px-1.5 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold"
                                                          title="Diminuisci pezzi mancanti"
                                                        >
                                                          -
                                                        </button>
                                                        <span className="px-1.5 font-black text-rose-800">
                                                          {finMissingEntry.missingQty || 1}
                                                        </span>
                                                        <button
                                                          type="button"
                                                          onClick={() => updateMissingItemQty(finKey, 1, finQty)}
                                                          className="px-1.5 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold"
                                                          title="Aumenta pezzi mancanti"
                                                        >
                                                          +
                                                        </button>
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Barra fissa in fondo alla scheda cliente */}
            <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-2xl px-3 py-3 sm:px-6">
              <div className="max-w-7xl mx-auto space-y-2.5">
                <input
                  type="text"
                  placeholder="Note rapide per la Sede (es. Rovinato o mancante in esposizione)..."
                  value={missingNotes}
                  onChange={(e) => setMissingNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full border ${
                        missingCount > 0
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {missingCount}{' '}
                      {missingCount === 1
                        ? 'materiale mancante selezionato'
                        : 'materiali mancanti selezionati'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={missingCount === 0}
                    onClick={() => handleSubmitMissingReport(selectedClient)}
                    className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold shadow-sm transition-colors ${
                      missingCount > 0
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    Invia Segnalazione Mancanti a Sede
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {agentTab === 'reintegri' && (() => {
        const activeReintegro = activeReintegroId
          ? myPendingReintegri.find((r) => r.id === activeReintegroId) || null
          : null;

        if (!activeReintegro) {
          return (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Reintegri da Consegnare ({myPendingReintegri.length})
                  </h2>
                  <p className="text-xs text-slate-400">
                    Materiali e finiture pronti inviati dalla Sede da consegnare ai tuoi clienti
                  </p>
                </div>
              </div>

              {reintegroSuccessBanner && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span>{reintegroSuccessBanner}</span>
                </div>
              )}

              {myPendingReintegri.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-sm">
                  Nessun reintegro da consegnare al momento.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {myPendingReintegri.map((rep) => {
                    const itemsList = Array.isArray(rep.items) ? rep.items : [];
                    const remainingItems = itemsList.filter((it) => !it.delivered);
                    const compNames = Array.from(
                      new Set(
                        itemsList.map((it) => {
                          const compObj = companies.find((c) => c.id === it.companyId);
                          return compObj?.name || it.companyName || 'Azienda';
                        })
                      )
                    );

                    return (
                      <button
                        key={rep.id}
                        type="button"
                        onClick={() => {
                          setActiveReintegroId(rep.id);
                          setCheckedReintegroItems({});
                          setReintegroSuccessBanner('');
                        }}
                        className="text-left p-3.5 rounded-xl border border-amber-200 bg-amber-50/30 hover:border-indigo-300 hover:bg-indigo-50/30 transition-all space-y-2 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-sm text-slate-900 truncate">
                              {rep.clientName}
                              {rep.clientProvince && ` (${rep.clientProvince})`}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Inviato da Sede:{' '}
                              <strong className="text-slate-700">
                                {formatDisplayDate(rep.officeDispatchedAt || rep.createdAt)}
                              </strong>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-indigo-600 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 flex-shrink-0">
                            Apri Pratica →
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                            {remainingItems.length} su {itemsList.length} da consegnare
                          </span>
                          {compNames.map((cn) => (
                            <span
                              key={cn}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200"
                            >
                              {cn}
                            </span>
                          ))}
                        </div>

                        {rep.notes && (
                          <div className="text-[11px] text-amber-900 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200 truncate">
                            Note: {rep.notes}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        // Vista dettaglio pratica di reintegro aperta
        const itemsList = Array.isArray(activeReintegro.items) ? activeReintegro.items : [];
        const remainingEntries = itemsList
          .map((it, idx) => ({ it, idx }))
          .filter(({ it }) => !it.delivered);
        const selectedIndices = remainingEntries
          .filter(({ idx }) => Boolean(checkedReintegroItems[idx]))
          .map(({ idx }) => idx);
        const allRemainingSelected =
          remainingEntries.length > 0 && selectedIndices.length === remainingEntries.length;

        // Raggruppa per azienda mantenendo l'indice originale
        const groupedByCompany = {};
        itemsList.forEach((it, idx) => {
          const cKey = it.companyId || it.companyName || 'other';
          if (!groupedByCompany[cKey]) {
            const compObj = companies.find((c) => c.id === it.companyId);
            groupedByCompany[cKey] = {
              companyName: compObj?.name || it.companyName || 'Azienda',
              entries: []
            };
          }
          groupedByCompany[cKey].entries.push({ it, idx });
        });

        return (
          <div className="space-y-4 pb-28 sm:pb-24">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveReintegroId(null);
                      setCheckedReintegroItems({});
                    }}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors flex-shrink-0"
                  >
                    ← Indietro
                  </button>
                  <div className="min-w-0">
                    <h2 className="font-bold text-base text-slate-900 truncate">
                      {activeReintegro.clientName}
                      {activeReintegro.clientProvince && ` (${activeReintegro.clientProvince})`}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Pronto da Sede il:{' '}
                      <strong className="text-slate-700">
                        {formatDisplayDate(
                          activeReintegro.officeDispatchedAt || activeReintegro.createdAt
                        )}
                      </strong>
                    </p>
                  </div>
                </div>

                {remainingEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (allRemainingSelected) {
                        setCheckedReintegroItems({});
                      } else {
                        const allMap = {};
                        remainingEntries.forEach(({ idx }) => {
                          allMap[idx] = true;
                        });
                        setCheckedReintegroItems(allMap);
                      }
                    }}
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors"
                  >
                    {allRemainingSelected ? 'Deseleziona tutti' : 'Seleziona tutti'}
                  </button>
                )}
              </div>

              {activeReintegro.notes && (
                <div className="text-xs bg-amber-50 text-amber-900 p-2.5 rounded-xl border border-amber-200">
                  <strong>Note segnalazione:</strong> {activeReintegro.notes}
                </div>
              )}

              {reintegroSuccessBanner && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span>{reintegroSuccessBanner}</span>
                </div>
              )}
            </div>

            {Object.entries(groupedByCompany).map(([cKey, group]) => (
              <div
                key={cKey}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between">
                  <span className="font-bold text-sm">{group.companyName}</span>
                  <span className="text-xs text-slate-300 font-semibold">
                    {group.entries.filter(({ it }) => !it.delivered).length} da consegnare
                  </span>
                </div>

                <div className="p-3.5 space-y-2">
                  {group.entries.map(({ it, idx }) => {
                    const missingQty = Math.max(1, Number(it.missingQty) || 1);
                    const isAlreadyDelivered = Boolean(it.delivered);
                    const isChecked = Boolean(checkedReintegroItems[idx]);

                    if (isAlreadyDelivered) {
                      return (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-2 opacity-80"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-black flex-shrink-0">
                              {missingQty}x
                            </span>
                            <span className="text-xs font-semibold text-slate-700 line-through truncate">
                              {it.type === 'support'
                                ? `Supporto completo: ${it.supportName}`
                                : `${it.supportName} → ${it.categoryName}: ${it.finishName}`}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-700 bg-white border border-emerald-200 px-2 py-0.5 rounded-full flex-shrink-0">
                            ✓ Consegnato
                          </span>
                        </div>
                      );
                    }

                    return (
                      <label
                        key={idx}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-emerald-50 border-emerald-300'
                            : 'bg-slate-50/60 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setCheckedReintegroItems((prev) => ({
                                ...prev,
                                [idx]: !prev[idx]
                              }))
                            }
                            className="rounded text-emerald-600 focus:ring-emerald-500 flex-shrink-0"
                          />
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-900 text-[11px] font-black flex-shrink-0">
                            {missingQty}x
                          </span>
                          <span className="text-xs font-bold text-slate-800 truncate">
                            {it.type === 'support'
                              ? `Supporto completo: ${it.supportName}`
                              : `${it.supportName} → ${it.categoryName}: ${it.finishName}`}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Barra fissa conferma consegna al cliente */}
            <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-2xl px-3 py-3 sm:px-6">
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700">
                  <span
                    className={`px-2.5 py-1 rounded-full border ${
                      selectedIndices.length > 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {selectedIndices.length} di {remainingEntries.length} voci selezionate
                  </span>
                </div>
                <button
                  type="button"
                  disabled={selectedIndices.length === 0}
                  onClick={() => {
                    if (!onConfirmMissingReportDelivery || selectedIndices.length === 0) return;
                    onConfirmMissingReportDelivery(activeReintegro.id, selectedIndices);
                    setCheckedReintegroItems({});
                    const remainingAfter = remainingEntries.length - selectedIndices.length;
                    if (remainingAfter <= 0) {
                      setActiveReintegroId(null);
                      setReintegroSuccessBanner(
                        `Consegna completata per ${activeReintegro.clientName}!`
                      );
                    } else {
                      setReintegroSuccessBanner(
                        `Consegna parziale registrata (${selectedIndices.length} consegnati, restano ${remainingAfter} da consegnare).`
                      );
                    }
                    setTimeout(() => setReintegroSuccessBanner(''), 5000);
                  }}
                  className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold shadow-sm transition-colors ${
                    selectedIndices.length > 0
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  Conferma Consegna al Cliente
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {agentTab === 'regali' && (() => {
        const q = giftsSearch.trim().toLowerCase();
        const filteredGiftRows = myGiftClients.filter(({ client, gift }) => {
          if (!q) return true;
          return (
            (client.name || '').toLowerCase().includes(q) ||
            (client.province || '').toLowerCase().includes(q) ||
            (gift.notes || '').toLowerCase().includes(q)
          );
        });

        const totalPrem = myGiftClients.reduce((s, r) => s + r.gift.premiumQty, 0);
        const delivPrem = myGiftClients.reduce((s, r) => s + r.gift.premiumDelivered, 0);
        const totalStd = myGiftClients.reduce((s, r) => s + r.gift.standardQty, 0);
        const delivStd = myGiftClients.reduce((s, r) => s + r.gift.standardDelivered, 0);

        return (
          <div className="space-y-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-rose-100 text-rose-700">
                    <Gift className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-bold text-sm sm:text-base text-slate-900">
                      Regali {currentGiftYear} ({myGiftClients.length} clienti)
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {pendingGiftClientsCount > 0
                        ? `${pendingGiftClientsCount} clienti con regali ancora da consegnare`
                        : 'Tutti i regali assegnati risultano consegnati'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  {totalPrem > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                      ⭐ Premium: {delivPrem}/{totalPrem}
                    </span>
                  )}
                  {totalStd > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
                      🎁 Standard: {delivStd}/{totalStd}
                    </span>
                  )}
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cerca cliente o provincia..."
                  value={giftsSearch}
                  onChange={(e) => setGiftsSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {filteredGiftRows.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                Nessun cliente con regali assegnati per il {currentGiftYear}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredGiftRows.map(({ client, gift }) => {
                  const premMissing = Math.max(0, gift.premiumQty - gift.premiumDelivered);
                  const stdMissing = Math.max(0, gift.standardQty - gift.standardDelivered);
                  const allDone = premMissing === 0 && stdMissing === 0;
                  const hasAnyDelivered = gift.premiumDelivered > 0 || gift.standardDelivered > 0;
                  const isVip = Array.isArray(client.tags) && client.tags.includes('vip');
                  const nowIso = new Date().toISOString();

                  return (
                    <div
                      key={client.id}
                      className={`p-3.5 rounded-2xl border shadow-2xs space-y-2.5 transition-colors ${
                        allDone
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm text-slate-900">{client.name}</span>
                            {isVip && <span title="VIP">⭐</span>}
                            {client.province && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {client.province}
                              </span>
                            )}
                            {allDone && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                ✓ Consegnato
                              </span>
                            )}
                            {hasAnyDelivered && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!window.confirm(`Vuoi annullare la consegna per ${client.name}?`)) {
                                    return;
                                  }
                                  updateAgentClientGift(client.id, (curr) => ({
                                    ...curr,
                                    premiumDelivered: 0,
                                    standardDelivered: 0,
                                    premiumDeliveredAt: null,
                                    standardDeliveredAt: null
                                  }));
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200 transition-colors"
                                title="Annulla consegna e riporta a 0 le quantità consegnate"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Annulla consegna</span>
                              </button>
                            )}
                          </div>
                          {gift.notes && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Note: <span className="text-slate-700 font-medium">{gift.notes}</span>
                            </div>
                          )}
                        </div>

                        {!allDone && (
                          <button
                            type="button"
                            onClick={() =>
                              updateAgentClientGift(client.id, (curr) => ({
                                ...curr,
                                premiumDelivered: curr.premiumQty,
                                standardDelivered: curr.standardQty,
                                premiumDeliveredAt: curr.premiumQty > 0 ? nowIso : curr.premiumDeliveredAt,
                                standardDeliveredAt: curr.standardQty > 0 ? nowIso : curr.standardDeliveredAt
                              }))
                            }
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-2xs transition-colors flex items-center gap-1 flex-shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Segna tutto consegnato</span>
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {gift.premiumQty > 0 && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold ${
                              premMissing === 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                updateAgentClientGift(client.id, (curr) => {
                                  const nextD = premMissing === 0 ? 0 : curr.premiumQty;
                                  return {
                                    ...curr,
                                    premiumDelivered: nextD,
                                    premiumDeliveredAt: nextD > 0 ? nowIso : null
                                  };
                                })
                              }
                              className="inline-flex items-center gap-1.5"
                              title="Tocca per segnare/annullare consegna Premium"
                            >
                              <span>{premMissing === 0 ? '✓' : '⭐'}</span>
                              <span>
                                {gift.premiumQty}x Premium
                              </span>
                              <span className="text-[10px] opacity-80">
                                ({gift.premiumDelivered}/{gift.premiumQty})
                              </span>
                            </button>
                            {gift.premiumQty > 1 && (
                              <div className="inline-flex items-center gap-1 ml-1 pl-1.5 border-l border-current/20">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAgentClientGift(client.id, (curr) => {
                                      const nextD = Math.max(0, curr.premiumDelivered - 1);
                                      return {
                                        ...curr,
                                        premiumDelivered: nextD,
                                        premiumDeliveredAt: nextD > 0 ? curr.premiumDeliveredAt || nowIso : null
                                      };
                                    })
                                  }
                                  className="w-5 h-5 rounded bg-white/80 hover:bg-white text-slate-800 font-bold leading-none"
                                >
                                  -
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAgentClientGift(client.id, (curr) => ({
                                      ...curr,
                                      premiumDelivered: Math.min(curr.premiumQty, curr.premiumDelivered + 1),
                                      premiumDeliveredAt: nowIso
                                    }))
                                  }
                                  className="w-5 h-5 rounded bg-white/80 hover:bg-white text-slate-800 font-bold leading-none"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {gift.standardQty > 0 && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold ${
                              stdMissing === 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-indigo-50 text-indigo-900 border-indigo-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                updateAgentClientGift(client.id, (curr) => {
                                  const nextD = stdMissing === 0 ? 0 : curr.standardQty;
                                  return {
                                    ...curr,
                                    standardDelivered: nextD,
                                    standardDeliveredAt: nextD > 0 ? nowIso : null
                                  };
                                })
                              }
                              className="inline-flex items-center gap-1.5"
                              title="Tocca per segnare/annullare consegna Standard"
                            >
                              <span>{stdMissing === 0 ? '✓' : '🎁'}</span>
                              <span>
                                {gift.standardQty}x Standard
                              </span>
                              <span className="text-[10px] opacity-80">
                                ({gift.standardDelivered}/{gift.standardQty})
                              </span>
                            </button>
                            {gift.standardQty > 1 && (
                              <div className="inline-flex items-center gap-1 ml-1 pl-1.5 border-l border-current/20">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAgentClientGift(client.id, (curr) => {
                                      const nextD = Math.max(0, curr.standardDelivered - 1);
                                      return {
                                        ...curr,
                                        standardDelivered: nextD,
                                        standardDeliveredAt: nextD > 0 ? curr.standardDeliveredAt || nowIso : null
                                      };
                                    })
                                  }
                                  className="w-5 h-5 rounded bg-white/80 hover:bg-white text-slate-800 font-bold leading-none"
                                >
                                  -
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAgentClientGift(client.id, (curr) => ({
                                      ...curr,
                                      standardDelivered: Math.min(curr.standardQty, curr.standardDelivered + 1),
                                      standardDeliveredAt: nowIso
                                    }))
                                  }
                                  className="w-5 h-5 rounded bg-white/80 hover:bg-white text-slate-800 font-bold leading-none"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

function ClientDeliveryRow({
  client,
  activeCompany,
  currentUpdate,
  delivery,
  defaultTargetQty,
  customMaterialsConfig,
  onOpenInventory,
  onToggle,
  onSaveDetails
}) {
  const [showDetails, setShowDetails] = useState(false);
  const [quantity, setQuantity] = useState(delivery ? delivery.quantity : defaultTargetQty);
  const [materialsState, setMaterialsState] = useState([]);
  const [notes, setNotes] = useState(delivery ? delivery.notes : '');
  const [alert, setAlert] = useState(delivery ? delivery.alert : false);
  const [customDateLocal, setCustomDateLocal] = useState('');
  const [savedBadge, setSavedBadge] = useState(false);

  // Filtra i materiali dell'aggiornamento in base ai supporti fissi e alle categorie attive del cliente
  const applicableContentItems = useMemo(() => {
    if (!currentUpdate || !Array.isArray(currentUpdate.contentItems)) return [];
    return currentUpdate.contentItems.filter((item) =>
      isContentItemApplicableForClient(item, client, activeCompany)
    );
  }, [currentUpdate, client, activeCompany]);

  const hasContentItems = applicableContentItems.length > 0;

  useEffect(() => {
    if (showDetails) return;
    const baseQty = delivery ? delivery.quantity || defaultTargetQty : defaultTargetQty;
    setQuantity(baseQty);
    setNotes(delivery ? delivery.notes || '' : '');
    setAlert(delivery ? !!delivery.alert : false);
    setCustomDateLocal(delivery ? toDateTimeLocal(delivery.deliveredAt) : toDateTimeLocal());

    if (applicableContentItems.length > 0) {
      setMaterialsState(
        applicableContentItems.map((item) => {
          const existingMat = delivery?.deliveredMaterials?.find(
            (m) => m.id === item.id || m.name === item.name
          );
          const unitQty = Number(item.qty) || 1;
          const expectedForClient =
            customMaterialsConfig && customMaterialsConfig[item.name] !== undefined
              ? Number(customMaterialsConfig[item.name])
              : unitQty * baseQty;
          return {
            id: item.id,
            name: item.name,
            unitQty,
            linkedEquipment: item.linkedEquipment || '',
            expectedQty: expectedForClient,
            deliveredQty: existingMat ? Number(existingMat.deliveredQty) : expectedForClient
          };
        })
      );
    } else {
      setMaterialsState([]);
    }
  }, [delivery, defaultTargetQty, customMaterialsConfig, applicableContentItems, showDetails]);

  const handleKitQuantityChange = (newKitQty) => {
    const safeKit = Math.max(1, newKitQty);
    setQuantity(safeKit);
    if (hasContentItems && !customMaterialsConfig) {
      setMaterialsState((prev) =>
        prev.map((m) => ({ ...m, deliveredQty: m.unitQty * safeKit }))
      );
    }
  };

  const handleSingleMaterialChange = (matId, delta) => {
    setMaterialsState((prev) =>
      prev.map((m) =>
        m.id === matId ? { ...m, deliveredQty: Math.max(0, m.deliveredQty + delta) } : m
      )
    );
  };

  const hasMaterialDiff = materialsState.some(
    (m) => m.deliveredQty !== (m.expectedQty !== undefined ? m.expectedQty : m.unitQty * defaultTargetQty)
  );
  const hasNotes = notes.trim().length > 0;
  const isQtyDifferentFromExpected =
    (!customMaterialsConfig && quantity !== defaultTargetQty) || hasMaterialDiff;
  const autoAlertRequired = isQtyDifferentFromExpected || hasNotes;

  const handleSave = () => {
    const isoDate = customDateLocal
      ? new Date(customDateLocal).toISOString()
      : new Date().toISOString();
    onSaveDetails(
      quantity,
      materialsState.map((m) => ({
        id: m.id,
        name: m.name,
        unitQty: m.unitQty,
        deliveredQty: m.deliveredQty
      })),
      notes,
      alert || autoAlertRequired,
      isoDate
    );
    setSavedBadge(true);
    setTimeout(() => {
      setSavedBadge(false);
      setShowDetails(false);
    }, 800);
  };

  const handleCancelDelivery = () => {
    onToggle();
    setShowDetails(false);
  };

  const isDelivered = !!delivery;

  return (
    <div className="py-3.5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start space-x-3 min-w-0">
          <div
            title={
              isDelivered
                ? 'Consegna confermata'
                : 'Apri Dettagli / Materiali e clicca Conferma & Salva'
            }
            className={`mt-0.5 w-6 h-6 rounded-lg flex items-center justify-center border flex-shrink-0 ${
              isDelivered
                ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm'
                : 'border-slate-300 bg-slate-100 text-slate-300'
            }`}
          >
            <Check className="w-4 h-4 stroke-[3]" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`font-bold text-sm ${
                  isDelivered ? 'line-through text-slate-500' : 'text-slate-900'
                }`}
              >
                {client.name}
              </span>
              {Array.isArray(client.tags) &&
                client.tags.map((tId) => {
                  const tagDef = CLIENT_IMPORTANCE_TAGS.find(
                    (t) => t.id === tId || t.label === tId
                  );
                  if (!tagDef) return null;
                  return (
                    <span
                      key={tagDef.id}
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${tagDef.badgeClass}`}
                    >
                      {tagDef.label}
                    </span>
                  );
                })}
              {isCompanyCustomPricingForClient(client, currentUpdate?.companyId) && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap bg-purple-50 text-purple-800 border-purple-300"
                  title="Listini Personalizzati (no scarico magazzino)"
                >
                  Pers.
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                Spettanti: {defaultTargetQty}
              </span>
              <button
                type="button"
                onClick={onOpenInventory}
                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 border border-slate-200 inline-flex items-center gap-1 transition-colors"
                title="Vedi inventario fisico in showroom"
              >
                <FolderOpen className="w-3 h-3" />
                <span>Dotazione</span>
              </button>
              {delivery?.alert && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                  Alert Sede
                </span>
              )}
            </div>

            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-3 mt-1">
              <span>
                Prov: <strong className="text-slate-600">{client.province}</strong>
              </span>
              {isDelivered && (
                <span className="text-emerald-600 font-medium">
                  {formatDisplayDate(delivery.deliveredAt)}
                </span>
              )}
            </div>

            {isDelivered && delivery.deliveredMaterials?.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {delivery.deliveredMaterials.map((mat, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                  >
                    {mat.deliveredQty}x {mat.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowDetails(!showDetails)}
          className="self-start sm:self-center text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-1.5 rounded-lg flex items-center space-x-1"
        >
          <span>{showDetails ? 'Chiudi' : 'Dettagli / Materiali'}</span>
          {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {showDetails && (
        <div className="bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-200 space-y-4 text-xs sm:ml-9">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 font-bold mb-1">Data & Ora Consegna</label>
              <input
                type="datetime-local"
                value={customDateLocal}
                onChange={(e) => setCustomDateLocal(e.target.value)}
                className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>

            <div>
              <label className="block text-slate-600 font-bold mb-1">
                Kit / Aggiornamenti Rilasciati
              </label>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => handleKitQuantityChange(quantity - 1)}
                  className="w-8 h-8 bg-white border border-slate-200 rounded-lg font-bold"
                >
                  -
                </button>
                <span className="font-bold text-sm px-3">{quantity}</span>
                <button
                  type="button"
                  onClick={() => handleKitQuantityChange(quantity + 1)}
                  className="w-8 h-8 bg-white border border-slate-200 rounded-lg font-bold"
                >
                  +
                </button>
                <span className="text-[11px] text-slate-400">(Spettanti: {defaultTargetQty})</span>
              </div>
            </div>
          </div>

          {hasContentItems ? (
            <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between font-bold text-slate-700 text-xs">
                <span>Singoli Materiali Consegnati</span>
                <span className="text-[10px] text-slate-400 font-normal">
                  (filtrati per dotazione cliente)
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {materialsState.map((mat) => (
                  <div key={mat.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-1 min-w-0">
                      <span className="font-bold text-slate-800">{mat.name}</span>
                      <span className="text-[10px] text-slate-400">
                        ({mat.unitQty} per kit)
                      </span>
                      {mat.linkedEquipment && (
                        <span className="text-[10px] bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded font-semibold ml-1">
                          🔗 {mat.linkedEquipment}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSingleMaterialChange(mat.id, -1)}
                        className="w-7 h-7 bg-slate-100 rounded-lg font-bold"
                      >
                        -
                      </button>
                      <span className="font-black w-6 text-center">{mat.deliveredQty}</span>
                      <button
                        type="button"
                        onClick={() => handleSingleMaterialChange(mat.id, 1)}
                        className="w-7 h-7 bg-slate-100 rounded-lg font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 text-slate-400 text-xs text-center italic">
              Nessun materiale specifico da consegnare per la dotazione showroom di questo cliente.
            </div>
          )}

          <div>
            <label className="block text-slate-600 font-bold mb-1">Note Consegna</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Es. Lasciato materiale extra..."
              className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <div>
              <label className="flex items-center space-x-2 cursor-pointer text-amber-700 font-semibold">
                <input
                  type="checkbox"
                  checked={alert || autoAlertRequired}
                  disabled={autoAlertRequired}
                  onChange={(e) => setAlert(e.target.checked)}
                  className="rounded border-amber-300 text-amber-600"
                />
                <span>Segnala Alert a Sede</span>
              </label>
              {autoAlertRequired && (
                <p className="text-[11px] text-indigo-700 font-semibold mt-0.5">
                  Alert automatico attivo (verrà notificato alla Sede al salvataggio).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isDelivered && (
                <button
                  type="button"
                  onClick={handleCancelDelivery}
                  className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold rounded-xl text-xs"
                >
                  Annulla Consegna
                </button>
              )}
              {savedBadge && <span className="text-emerald-600 font-bold text-xs">Salvato!</span>}
              <button
                type="button"
                onClick={handleSave}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs"
              >
                Conferma & Salva
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OfficeView({
  agents,
  setAgents,
  companies,
  setCompanies,
  updates,
  setUpdates,
  clients,
  setClients,
  deliveries,
  setDeliveries,
  warehouseItems,
  setWarehouseItems,
  missingReports = [],
  setMissingReports,
  christmasGifts = [],
  setChristmasGifts,
  onRestoreWarehouseFromDelivery
}) {
  const [activeTab, setActiveTab] = useState('dashboard');

  const activeAlertsCount = useMemo(
    () =>
      deliveries.filter((d) => d.delivered && d.alert && !d.alertResolved).length +
      missingReports.filter((r) => r.status !== 'resolved' && r.status !== 'consegnato').length,
    [deliveries, missingReports]
  );
  const lowStockWarehouseCount = useMemo(
    () => warehouseItems.filter((w) => Number(w.quantity) < 5).length,
    [warehouseItems]
  );

  return (
    <div className="space-y-6">
      <div className="bg-white p-1.5 rounded-2xl shadow-sm border border-slate-200 grid grid-cols-2 sm:flex sm:flex-wrap gap-1">
        {[
          { id: 'dashboard', label: 'Dashboard', icon: BarChart2 },
          { id: 'totals', label: 'Fabbisogno & Totali', icon: Box },
          { id: 'history', label: 'Registro Consegne', icon: ClipboardList },
          {
            id: 'warehouse',
            label: 'Magazzino',
            icon: Package,
            badge: lowStockWarehouseCount,
            badgeColor: 'bg-rose-600'
          },
          { id: 'alerts', label: 'Alert Materiali', icon: AlertTriangle, badge: activeAlertsCount },
          { id: 'clients', label: 'Gestione Clienti', icon: Users },
          { id: 'companies', label: 'Aziende & Cataloghi', icon: Building2 },
          { id: 'christmas', label: 'Regali', icon: Gift },
          { id: 'agents', label: 'Anagrafica Agenti', icon: Shield }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center sm:justify-start space-x-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs font-semibold ${
                isActive ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{tab.label}</span>
              {tab.badge > 0 && (
                <span
                  className={`${
                    tab.badgeColor || 'bg-amber-500'
                  } text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-1`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'dashboard' && (
        <DashboardTab
          agents={agents}
          updates={updates}
          clients={clients}
          deliveries={deliveries}
          warehouseItems={warehouseItems}
          onNavigate={setActiveTab}
        />
      )}
      {activeTab === 'totals' && (
        <RequirementsTotalsTab
          companies={companies}
          updates={updates}
          clients={clients}
          deliveries={deliveries}
          setDeliveries={setDeliveries}
          agents={agents}
          warehouseItems={warehouseItems}
        />
      )}
      {activeTab === 'history' && (
        <DeliveryRegistryTab
          agents={agents}
          companies={companies}
          updates={updates}
          clients={clients}
          deliveries={deliveries}
          setDeliveries={setDeliveries}
          onRestoreWarehouseFromDelivery={onRestoreWarehouseFromDelivery}
        />
      )}
      {activeTab === 'warehouse' && (
        <WarehouseManagerTab
          companies={companies}
          updates={updates}
          warehouseItems={warehouseItems}
          setWarehouseItems={setWarehouseItems}
        />
      )}
      {activeTab === 'alerts' && (
        <AlertsTab
          agents={agents}
          companies={companies}
          updates={updates}
          clients={clients}
          setClients={setClients}
          deliveries={deliveries}
          setDeliveries={setDeliveries}
          missingReports={missingReports}
          setMissingReports={setMissingReports}
        />
      )}
      {activeTab === 'clients' && (
        <ClientsManagerTab
          agents={agents}
          companies={companies}
          updates={updates}
          clients={clients}
          setClients={setClients}
          setDeliveries={setDeliveries}
        />
      )}
      {activeTab === 'companies' && (
        <CompaniesUpdatesTab
          companies={companies}
          setCompanies={setCompanies}
          updates={updates}
          setUpdates={setUpdates}
          setDeliveries={setDeliveries}
        />
      )}
      {activeTab === 'christmas' && (
        <GiftsTab
          agents={agents}
          clients={clients}
          christmasGifts={christmasGifts}
          setChristmasGifts={setChristmasGifts}
        />
      )}
      {activeTab === 'agents' && (
        <AgentsManagerTab
          agents={agents}
          setAgents={setAgents}
          clients={clients}
          setClients={setClients}
        />
      )}
    </div>
  );
}

function GiftsTab({ agents = [], clients = [], christmasGifts = [], setChristmasGifts }) {
  const [selectedYear, setSelectedYear] = useState('2026');
  const [searchQuery, setSearchQuery] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'configured' | 'pending' | 'delivered'

  const safeClients = Array.isArray(clients) ? clients : [];
  const safeAgents = Array.isArray(agents) ? agents : [];
  const safeGifts = Array.isArray(christmasGifts) ? christmasGifts : [];

  const agentById = useMemo(() => new Map(safeAgents.map((a) => [a.id, a])), [safeAgents]);
  const fieldAgents = useMemo(() => safeAgents.filter((a) => a.role === 'agent'), [safeAgents]);

  const availableYears = useMemo(() => {
    const yrs = new Set(['2025', '2026', '2027', '2028']);
    safeGifts.forEach((g) => {
      if (g?.year) yrs.add(String(g.year));
    });
    return Array.from(yrs).sort((a, b) => Number(b) - Number(a));
  }, [safeGifts]);

  // Mappa per cliente nell'anno selezionato: { premiumQty, premiumDelivered, standardQty, standardDelivered, notes }
  const clientGiftMap = useMemo(() => {
    const map = new Map();
    safeGifts
      .filter((g) => String(g?.year || '2026') === String(selectedYear))
      .forEach((g) => {
        if (!g?.clientId) return;
        const existing = map.get(g.clientId) || {
          premiumQty: 0,
          premiumDelivered: 0,
          standardQty: 0,
          standardDelivered: 0,
          notes: ''
        };
        if (g.premiumQty !== undefined || g.standardQty !== undefined) {
          existing.premiumQty = Math.max(0, Number(g.premiumQty) || 0);
          existing.premiumDelivered = Math.max(
            0,
            Math.min(existing.premiumQty, Number(g.premiumDelivered) || 0)
          );
          existing.standardQty = Math.max(0, Number(g.standardQty) || 0);
          existing.standardDelivered = Math.max(
            0,
            Math.min(existing.standardQty, Number(g.standardDelivered) || 0)
          );
          if (g.notes) existing.notes = g.notes;
        } else {
          // Retrocompatibilità con eventuali vecchie righe per tipo
          const q = Math.max(1, Number(g.quantity) || 1);
          if ((g.giftType || 'standard') === 'premium') {
            existing.premiumQty += q;
            if (g.delivered) existing.premiumDelivered += q;
          } else {
            existing.standardQty += q;
            if (g.delivered) existing.standardDelivered += q;
          }
          if (g.notes && !existing.notes) existing.notes = g.notes;
        }
        map.set(g.clientId, existing);
      });
    return map;
  }, [safeGifts, selectedYear]);

  const getClientGift = (clientId) =>
    clientGiftMap.get(clientId) || {
      premiumQty: 0,
      premiumDelivered: 0,
      standardQty: 0,
      standardDelivered: 0,
      notes: ''
    };

  const upsertClientGift = (clientId, patchOrUpdater) => {
    const yearStr = String(selectedYear);
    setChristmasGifts((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const current = getClientGift(clientId);
      const nextValues =
        typeof patchOrUpdater === 'function'
          ? patchOrUpdater(current)
          : { ...current, ...patchOrUpdater };

      const premQ = Math.max(0, Number(nextValues.premiumQty) || 0);
      const premD = Math.max(0, Math.min(premQ, Number(nextValues.premiumDelivered) || 0));
      const stdQ = Math.max(0, Number(nextValues.standardQty) || 0);
      const stdD = Math.max(0, Math.min(stdQ, Number(nextValues.standardDelivered) || 0));
      const cleanNotes = String(nextValues.notes || '');

      const filtered = list.filter(
        (g) => !(g?.clientId === clientId && String(g?.year || '2026') === yearStr)
      );

      if (premQ === 0 && stdQ === 0 && !cleanNotes.trim()) {
        return filtered;
      }

      return [
        {
          id: `gift_${yearStr}_${clientId}`,
          year: yearStr,
          clientId,
          premiumQty: premQ,
          premiumDelivered: premD,
          standardQty: stdQ,
          standardDelivered: stdD,
          notes: cleanNotes,
          updatedAt: new Date().toISOString()
        },
        ...filtered
      ];
    });
  };

  const summary = useMemo(() => {
    let premTotal = 0;
    let premDeliv = 0;
    let stdTotal = 0;
    let stdDeliv = 0;
    clientGiftMap.forEach((rec) => {
      premTotal += rec.premiumQty;
      premDeliv += rec.premiumDelivered;
      stdTotal += rec.standardQty;
      stdDeliv += rec.standardDelivered;
    });
    return {
      premium: {
        total: premTotal,
        delivered: premDeliv,
        missing: Math.max(0, premTotal - premDeliv)
      },
      standard: {
        total: stdTotal,
        delivered: stdDeliv,
        missing: Math.max(0, stdTotal - stdDeliv)
      }
    };
  }, [clientGiftMap]);

  const agentBreakdown = useMemo(() => {
    const byAgent = new Map();
    fieldAgents.forEach((ag) => {
      byAgent.set(ag.id, {
        agentId: ag.id,
        agentName: ag.name || 'Agente',
        premTotal: 0,
        premDelivered: 0,
        stdTotal: 0,
        stdDelivered: 0
      });
    });

    safeClients.forEach((cl) => {
      const rec = clientGiftMap.get(cl.id);
      if (!rec) return;
      const agId = cl.agentId || '__unassigned__';
      if (!byAgent.has(agId)) {
        byAgent.set(agId, {
          agentId: agId,
          agentName: agentById.get(agId)?.name || 'Non assegnato',
          premTotal: 0,
          premDelivered: 0,
          stdTotal: 0,
          stdDelivered: 0
        });
      }
      const row = byAgent.get(agId);
      row.premTotal += rec.premiumQty;
      row.premDelivered += rec.premiumDelivered;
      row.stdTotal += rec.standardQty;
      row.stdDelivered += rec.standardDelivered;
    });

    return Array.from(byAgent.values())
      .filter((r) => r.premTotal > 0 || r.stdTotal > 0 || fieldAgents.some((fa) => fa.id === r.agentId))
      .sort((a, b) => (a.agentName || '').localeCompare(b.agentName || ''));
  }, [safeClients, clientGiftMap, fieldAgents, agentById]);

  const configuredClientsCount = useMemo(() => {
    let count = 0;
    clientGiftMap.forEach((rec) => {
      if (rec.premiumQty > 0 || rec.standardQty > 0) count += 1;
    });
    return count;
  }, [clientGiftMap]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return safeClients
      .filter((cl) => {
        if (agentFilter && cl.agentId !== agentFilter) return false;
        const rec = getClientGift(cl.id);
        const totalAssigned = rec.premiumQty + rec.standardQty;
        const totalMissing =
          Math.max(0, rec.premiumQty - rec.premiumDelivered) +
          Math.max(0, rec.standardQty - rec.standardDelivered);

        if (statusFilter === 'configured' && totalAssigned === 0) return false;
        if (statusFilter === 'pending' && totalMissing === 0) return false;
        if (statusFilter === 'delivered' && (totalAssigned === 0 || totalMissing > 0)) return false;

        if (q) {
          const agName = (agentById.get(cl.agentId)?.name || '').toLowerCase();
          const clName = (cl.name || '').toLowerCase();
          const clProv = (cl.province || '').toLowerCase();
          const clNotes = (rec.notes || '').toLowerCase();
          if (!clName.includes(q) && !clProv.includes(q) && !agName.includes(q) && !clNotes.includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [safeClients, agentFilter, statusFilter, searchQuery, clientGiftMap, agentById]);

  const handleExportExcel = () => {
    const headers = [
      'Anno',
      'Cliente',
      'Provincia',
      'Agente',
      'Premium Assegnati',
      'Premium Consegnati',
      'Premium Mancanti',
      'Standard Assegnati',
      'Standard Consegnati',
      'Standard Mancanti',
      'Note'
    ];
    const rows = [];
    filteredClients.forEach((cl) => {
      const rec = getClientGift(cl.id);
      if (rec.premiumQty === 0 && rec.standardQty === 0 && !rec.notes) return;
      const agName = agentById.get(cl.agentId)?.name || '—';
      rows.push([
        selectedYear,
        cl.name || '',
        cl.province || '',
        agName,
        rec.premiumQty,
        rec.premiumDelivered,
        Math.max(0, rec.premiumQty - rec.premiumDelivered),
        rec.standardQty,
        rec.standardDelivered,
        Math.max(0, rec.standardQty - rec.standardDelivered),
        rec.notes || ''
      ]);
    });
    exportToExcelCSV(`Regali_${selectedYear}`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* Intestazione + Filtro Anno + Export */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-rose-100 text-rose-700">
            <Gift className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">Regali {selectedYear}</h3>
            <p className="text-xs text-slate-500">
              Gestione quantità Premium e Standard per cliente (indipendente da cataloghi e magazzino)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-bold text-slate-600">Anno:</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="text-xs p-2 border border-slate-200 rounded-xl bg-slate-50 font-bold text-slate-800"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Anno {yr}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Esporta Excel</span>
          </button>
        </div>
      </div>

      {/* Riepiloghi automatici Premium & Standard */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-black text-amber-900">⭐ Regali PREMIUM ({selectedYear})</span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900">
              {summary.premium.total} assegnati
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center bg-white/90 p-2.5 rounded-xl border border-amber-200/80 text-xs">
            <div>
              <div className="text-slate-500 font-bold">Assegnati</div>
              <div className="text-lg font-black text-slate-900">{summary.premium.total}</div>
            </div>
            <div>
              <div className="text-emerald-600 font-bold">Consegnati</div>
              <div className="text-lg font-black text-emerald-600">{summary.premium.delivered}</div>
            </div>
            <div>
              <div className="text-amber-600 font-bold">Mancanti</div>
              <div className="text-lg font-black text-amber-600">{summary.premium.missing}</div>
            </div>
          </div>
        </div>

        <div className="bg-gradient-to-br from-indigo-50 to-slate-50 border border-indigo-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-black text-indigo-900">🎁 Regali STANDARD ({selectedYear})</span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-200/70 text-indigo-900">
              {summary.standard.total} assegnati
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center bg-white/90 p-2.5 rounded-xl border border-indigo-200/80 text-xs">
            <div>
              <div className="text-slate-500 font-bold">Assegnati</div>
              <div className="text-lg font-black text-slate-900">{summary.standard.total}</div>
            </div>
            <div>
              <div className="text-emerald-600 font-bold">Consegnati</div>
              <div className="text-lg font-black text-emerald-600">{summary.standard.delivered}</div>
            </div>
            <div>
              <div className="text-rose-600 font-bold">Mancanti</div>
              <div className="text-lg font-black text-rose-600">{summary.standard.missing}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Suddivisione per Agente */}
      {agentBreakdown.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
            <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">
              Riepilogo Regali per Agente ({selectedYear})
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-500 font-bold text-[11px] uppercase">
                <tr>
                  <th className="px-4 py-2.5">Agente</th>
                  <th className="px-4 py-2.5 text-center text-amber-800">
                    Premium (Ass. / Cons. / Manc.)
                  </th>
                  <th className="px-4 py-2.5 text-center text-indigo-800">
                    Standard (Ass. / Cons. / Manc.)
                  </th>
                  <th className="px-4 py-2.5 text-center">Totale Assegnati</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agentBreakdown.map((row) => {
                  const premMiss = Math.max(0, row.premTotal - row.premDelivered);
                  const stdMiss = Math.max(0, row.stdTotal - row.stdDelivered);
                  return (
                    <tr key={row.agentId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-slate-900">{row.agentName}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="font-black text-slate-800">{row.premTotal}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className="font-bold text-emerald-600">{row.premDelivered}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className={`font-bold ${premMiss > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                          {premMiss}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="font-black text-slate-800">{row.stdTotal}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className="font-bold text-emerald-600">{row.stdDelivered}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className={`font-bold ${stdMiss > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                          {stdMiss}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center font-black text-slate-900">
                        {row.premTotal + row.stdTotal}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ricerca e Tabella Clienti con contatori rapidi */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="font-bold text-sm text-slate-900">
            Clienti ({filteredClients.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cerca cliente, agente, provincia..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl w-56"
              />
            </div>
            <select
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              className="text-xs p-1.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="">Tutti gli Agenti</option>
              {fieldAgents.map((ag) => (
                <option key={ag.id} value={ag.id}>
                  {ag.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs p-1.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="all">Tutti i Clienti</option>
              <option value="configured">Solo con Regali ({configuredClientsCount})</option>
              <option value="pending">Con Regali Mancanti</option>
              <option value="delivered">Tutti Consegnati</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold text-[11px] uppercase">
              <tr>
                <th className="px-4 py-2.5">Cliente</th>
                <th className="px-4 py-2.5">Prov.</th>
                <th className="px-4 py-2.5">Agente</th>
                <th className="px-4 py-2.5 text-center text-amber-800">Premium</th>
                <th className="px-4 py-2.5 text-center text-indigo-800">Standard</th>
                <th className="px-4 py-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-8 text-center text-slate-400">
                    Nessun cliente trovato con i filtri selezionati.
                  </td>
                </tr>
              ) : (
                filteredClients.map((cl) => {
                  const rec = getClientGift(cl.id);
                  const agName = agentById.get(cl.agentId)?.name || '—';
                  const isVip = Array.isArray(cl.tags) && cl.tags.includes('vip');

                  return (
                    <tr key={cl.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{cl.name}</span>
                          {isVip && <span title="VIP">⭐</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 font-semibold whitespace-nowrap">
                        {cl.province || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{agName}</td>

                      {/* Contatore rapido Premium */}
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
                          <div className="inline-flex items-center gap-1 bg-amber-50/70 border border-amber-200 rounded-lg px-1.5 py-1">
                            <button
                              type="button"
                              onClick={() =>
                                upsertClientGift(cl.id, (curr) => ({
                                  ...curr,
                                  premiumQty: Math.max(0, curr.premiumQty - 1)
                                }))
                              }
                              className="w-6 h-6 bg-white border border-amber-200 rounded font-bold text-amber-900 hover:bg-amber-100"
                            >
                              -
                            </button>
                            <span className="font-black w-7 text-center text-amber-900">
                              {rec.premiumQty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                upsertClientGift(cl.id, (curr) => ({
                                  ...curr,
                                  premiumQty: curr.premiumQty + 1
                                }))
                              }
                              className="w-6 h-6 bg-white border border-amber-200 rounded font-bold text-amber-900 hover:bg-amber-100"
                            >
                              +
                            </button>
                          </div>
                          {rec.premiumQty > 0 && (
                            <div className="inline-flex items-center gap-1 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    premiumDelivered: Math.max(0, curr.premiumDelivered - 1)
                                  }))
                                }
                                className="w-4 h-4 rounded bg-slate-100 hover:bg-slate-200 font-bold text-slate-600"
                                title="Riduci consegnati Premium"
                              >
                                -
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    premiumDelivered:
                                      curr.premiumDelivered >= curr.premiumQty ? 0 : curr.premiumQty
                                  }))
                                }
                                className={`px-1.5 py-0.5 rounded font-bold border ${
                                  rec.premiumDelivered >= rec.premiumQty
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                }`}
                                title="Clicca per segnare tutti consegnati / azzerare"
                              >
                                Cons: {rec.premiumDelivered}/{rec.premiumQty}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    premiumDelivered: Math.min(curr.premiumQty, curr.premiumDelivered + 1)
                                  }))
                                }
                                className="w-4 h-4 rounded bg-slate-100 hover:bg-slate-200 font-bold text-slate-600"
                                title="Aumenta consegnati Premium"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Contatore rapido Standard */}
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
                          <div className="inline-flex items-center gap-1 bg-indigo-50/70 border border-indigo-200 rounded-lg px-1.5 py-1">
                            <button
                              type="button"
                              onClick={() =>
                                upsertClientGift(cl.id, (curr) => ({
                                  ...curr,
                                  standardQty: Math.max(0, curr.standardQty - 1)
                                }))
                              }
                              className="w-6 h-6 bg-white border border-indigo-200 rounded font-bold text-indigo-900 hover:bg-indigo-100"
                            >
                              -
                            </button>
                            <span className="font-black w-7 text-center text-indigo-900">
                              {rec.standardQty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                upsertClientGift(cl.id, (curr) => ({
                                  ...curr,
                                  standardQty: curr.standardQty + 1
                                }))
                              }
                              className="w-6 h-6 bg-white border border-indigo-200 rounded font-bold text-indigo-900 hover:bg-indigo-100"
                            >
                              +
                            </button>
                          </div>
                          {rec.standardQty > 0 && (
                            <div className="inline-flex items-center gap-1 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    standardDelivered: Math.max(0, curr.standardDelivered - 1)
                                  }))
                                }
                                className="w-4 h-4 rounded bg-slate-100 hover:bg-slate-200 font-bold text-slate-600"
                                title="Riduci consegnati Standard"
                              >
                                -
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    standardDelivered:
                                      curr.standardDelivered >= curr.standardQty ? 0 : curr.standardQty
                                  }))
                                }
                                className={`px-1.5 py-0.5 rounded font-bold border ${
                                  rec.standardDelivered >= rec.standardQty
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                }`}
                                title="Clicca per segnare tutti consegnati / azzerare"
                              >
                                Cons: {rec.standardDelivered}/{rec.standardQty}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  upsertClientGift(cl.id, (curr) => ({
                                    ...curr,
                                    standardDelivered: Math.min(curr.standardQty, curr.standardDelivered + 1)
                                  }))
                                }
                                className="w-4 h-4 rounded bg-slate-100 hover:bg-slate-200 font-bold text-slate-600"
                                title="Aumenta consegnati Standard"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Note opzionali */}
                      <td className="px-4 py-2.5 min-w-[180px]">
                        <input
                          type="text"
                          value={rec.notes || ''}
                          onChange={(e) => upsertClientGift(cl.id, { notes: e.target.value })}
                          placeholder="Note opzionali..."
                          className="w-full p-1.5 text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-lg"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DashboardTab({ agents, updates, clients, deliveries, warehouseItems = [], onNavigate }) {
  const deliveredRecords = deliveries.filter((d) => d.delivered);
  const activeAlerts = deliveredRecords.filter((d) => d.alert && !d.alertResolved);
  const lowStockCount = warehouseItems.filter((w) => Number(w.quantity) < 5).length;
  const fieldAgents = agents.filter((a) => a.role === 'agent');

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-bold text-slate-400 uppercase">Consegne Registrate</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{deliveredRecords.length}</div>
        </div>
        <div
          onClick={() => onNavigate('alerts')}
          className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm cursor-pointer hover:border-amber-300"
        >
          <div className="text-xs font-bold text-amber-500 uppercase">Alert Materiale Aperti</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{activeAlerts.length}</div>
        </div>
        <div
          onClick={() => onNavigate('warehouse')}
          className={`bg-white p-4 rounded-2xl border shadow-sm cursor-pointer ${
            lowStockCount > 0 ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200'
          }`}
        >
          <div className="text-xs font-bold text-rose-600 uppercase">Scorte sotto 5 pz</div>
          <div className="text-2xl font-black text-rose-600 mt-1">{lowStockCount}</div>
        </div>
        <div
          onClick={() => onNavigate('totals')}
          className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm cursor-pointer"
        >
          <div className="text-xs font-bold text-emerald-600 uppercase">Cataloghi Pubblicati</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{updates.length}</div>
        </div>
      </div>

      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <h3 className="font-bold text-slate-800 text-sm">Avanzamento Consegne per Agente</h3>
        {fieldAgents.length === 0 ? (
          <p className="text-xs text-slate-400">Nessun agente registrato.</p>
        ) : (
          <div className="space-y-4">
            {fieldAgents.map((ag) => {
              const agClients = clients.filter((c) => c.agentId === ag.id || c.agentId === ag.name);
              let totalExpected = 0;
              agClients.forEach((cl) => {
                (cl.companyIds || []).forEach((compId) => {
                  totalExpected += updates.filter((u) => u.companyId === compId).length;
                });
              });
              const agCompleted = deliveredRecords.filter((d) => d.agentId === ag.id).length;
              const pct =
                totalExpected > 0 ? Math.min(100, Math.round((agCompleted / totalExpected) * 100)) : 0;
              return (
                <div key={ag.id} className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{ag.name}</span>
                    <span className="text-indigo-600">
                      {agCompleted} / {totalExpected} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2.5">
                    <div className="bg-indigo-600 h-2.5 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function RequirementsTotalsTab({
  companies,
  updates,
  clients,
  deliveries,
  setDeliveries,
  agents = [],
  warehouseItems = []
}) {
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState('');
  const [selectedYearFolder, setSelectedYearFolder] = useState('all');
  const [fabbisognoMode, setFabbisognoMode] = useState('standard');
  const [realignNotice, setRealignNotice] = useState('');

  const agentById = useMemo(() => new Map((agents || []).map((a) => [a.id, a])), [agents]);

  const findWarehouseStock = (compId, materialName) => {
    const safeWh = Array.isArray(warehouseItems) ? warehouseItems : [];
    const exactMatch = safeWh.find(
      (w) => w?.companyId === compId && matchItemNames(w.name, materialName)
    );
    if (exactMatch) return Number(exactMatch.quantity) || 0;
    const genericMatch = safeWh.find(
      (w) => !w?.companyId && matchItemNames(w.name, materialName)
    );
    return genericMatch ? Number(genericMatch.quantity) || 0 : null;
  };

  const getClientCustomSupportsList = (cl, company) => {
    const cfg = cl?.companyConfigs?.[company.id] || {};
    const companySupports = getCompanySupports(company);
    const clientSupportsMap = cfg.customMaterials || cfg.fixedSupports || {};
    return companySupports
      .filter((supportName) => isSupportCustomForClient(cl, company.id, supportName))
      .map((supportName) => {
        const rawQty =
          clientSupportsMap[supportName] !== undefined
            ? Number(clientSupportsMap[supportName])
            : cfg.quantity !== undefined
            ? Number(cfg.quantity)
            : 1;
        return {
          name: supportName,
          qty: Math.max(0, isNaN(rawQty) ? 0 : rawQty)
        };
      })
      .filter((item) => item.qty > 0);
  };

  const clientById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const isClientInMode = (cl, compId, mode = fabbisognoMode) =>
    mode === 'custom'
      ? isCompanyCustomPricingForClient(cl, compId)
      : !isCompanyCustomPricingForClient(cl, compId);

  const isDeliveryInMode = (d, compId, mode = fabbisognoMode) => {
    const cl = clientById.get(d.clientId);
    if (!cl) return mode === 'standard';
    return isClientInMode(cl, compId, mode);
  };

  const availableYears = useMemo(() => {
    const s = new Set();
    updates.forEach((u) => s.add(String(u.year || new Date().getFullYear())));
    return Array.from(s).sort((a, b) => Number(b) - Number(a));
  }, [updates]);

  const visibleCompanies = useMemo(
    () => (selectedCompanyFilter ? companies.filter((c) => c.id === selectedCompanyFilter) : companies),
    [companies, selectedCompanyFilter]
  );

  const customPairsCount = useMemo(
    () =>
      visibleCompanies.reduce(
        (sum, comp) =>
          sum + clients.filter((c) => c.companyIds?.includes(comp.id) && isCompanyCustomPricingForClient(c, comp.id)).length,
        0
      ),
    [visibleCompanies, clients]
  );

  const displayedCompanies = useMemo(() => {
    if (fabbisognoMode === 'custom') {
      return visibleCompanies.filter((comp) =>
        clients.some((c) => c.companyIds?.includes(comp.id) && isCompanyCustomPricingForClient(c, comp.id))
      );
    }
    return visibleCompanies;
  }, [visibleCompanies, clients, fabbisognoMode]);

  const computeUpdateRequirements = (upd, company, mode = fabbisognoMode) => {
    const allCompClients = clients.filter((c) => c.companyIds?.includes(company.id));
    const updItems = Array.isArray(upd.contentItems) ? upd.contentItems : [];
    const hasItems = updItems.length > 0;

    if (mode === 'custom') {
      const itemStats = updItems
        .map((item) => {
          const applicableClients = allCompClients.filter(
            (cl) =>
              isContentItemApplicableForClient(item, cl, company) &&
              isContentItemCustomForClient(item, cl, company)
          );
          const unitQty = Number(item.qty) || 1;
          const neededMatQty = applicableClients.reduce((sum, cl) => {
            const clCfg = cl.companyConfigs?.[company.id] || {};
            const baseQty = Math.max(1, Number(clCfg.quantity) || 1);
            const customVal = clCfg.customMaterials?.[item.name];
            return sum + (customVal !== undefined ? Number(customVal) : unitQty * baseQty);
          }, 0);
          const deliveredMatQty = deliveries
            .filter((d) => {
              if (d.updateId !== upd.id || !d.delivered) return false;
              const cl = clientById.get(d.clientId);
              return Boolean(cl && isContentItemCustomForClient(item, cl, company));
            })
            .reduce((sum, d) => {
              const foundMat = d.deliveredMaterials?.find((m) => m.id === item.id || m.name === item.name);
              return sum + (foundMat ? Number(foundMat.deliveredQty) || 0 : 0);
            }, 0);
          return {
            item,
            applicableCount: applicableClients.length,
            totalPoolCount: allCompClients.length,
            neededMatQty,
            deliveredMatQty,
            missingMatQty: Math.max(0, neededMatQty - deliveredMatQty)
          };
        })
        .filter((stat) => stat.applicableCount > 0 || stat.deliveredMatQty > 0);

      const visibleItems = itemStats.map((s) => s.item);
      const customClients = allCompClients.filter((c) => isCompanyCustomPricingForClient(c, company.id));
      const eligibleClients = hasItems
        ? allCompClients.filter((cl) =>
            updItems.some(
              (item) =>
                isContentItemApplicableForClient(item, cl, company) &&
                isContentItemCustomForClient(item, cl, company)
            )
          )
        : customClients;

      if (hasItems && visibleItems.length === 0 && eligibleClients.length === 0) {
        return { shouldShow: false, visibleItems: [], eligibleClients: [], expectedKits: 0, delivKits: 0, itemStats: [] };
      }

      const eligibleIdSet = new Set(eligibleClients.map((cl) => cl.id));
      const expectedKits = eligibleClients.reduce(
        (sum, cl) => sum + Math.max(1, Number(cl.companyConfigs?.[company.id]?.quantity) || 1),
        0
      );
      const delivKits = deliveries
        .filter((d) => d.updateId === upd.id && d.delivered && eligibleIdSet.has(d.clientId))
        .reduce((sum, d) => sum + (Number(d.quantity) || 1), 0);

      return { shouldShow: true, visibleItems, eligibleClients, expectedKits, delivKits, itemStats };
    }

    // Standard mode: exclude clients with Pers. active on this company so totals match standard warehouse
    const visibleItems = updItems;
    const standardClients = allCompClients.filter((c) => !isCompanyCustomPricingForClient(c, company.id));
    const eligibleClients = hasItems
      ? standardClients.filter((cl) =>
          visibleItems.some((item) => isContentItemApplicableForClient(item, cl, company))
        )
      : standardClients;
    const eligibleIdSet = new Set(eligibleClients.map((cl) => cl.id));
    const expectedKits = eligibleClients.reduce(
      (sum, cl) => sum + Math.max(1, Number(cl.companyConfigs?.[company.id]?.quantity) || 1),
      0
    );
    const delivKits = deliveries
      .filter((d) => {
        if (d.updateId !== upd.id || !d.delivered) return false;
        const cl = clientById.get(d.clientId);
        if (!cl) return true;
        if (isCompanyCustomPricingForClient(cl, company.id)) return false;
        return eligibleIdSet.has(cl.id);
      })
      .reduce((sum, d) => sum + (Number(d.quantity) || 1), 0);

    const itemStats = visibleItems.map((item) => {
      const applicableClients = standardClients.filter((cl) =>
        isContentItemApplicableForClient(item, cl, company)
      );
      const unitQty = Number(item.qty) || 1;
      const neededMatQty = applicableClients.reduce((sum, cl) => {
        const clCfg = cl.companyConfigs?.[company.id] || {};
        const baseQty = Math.max(1, Number(clCfg.quantity) || 1);
        const customVal = clCfg.customMaterials?.[item.name];
        return sum + (customVal !== undefined ? Number(customVal) : unitQty * baseQty);
      }, 0);
      const deliveredMatQty = deliveries
        .filter((d) => {
          if (d.updateId !== upd.id || !d.delivered) return false;
          const cl = clientById.get(d.clientId);
          return !cl || !isCompanyCustomPricingForClient(cl, company.id);
        })
        .reduce((sum, d) => {
          const foundMat = d.deliveredMaterials?.find((m) => m.id === item.id || m.name === item.name);
          return sum + (foundMat ? Number(foundMat.deliveredQty) || 0 : 0);
        }, 0);
      const missingMatQty = Math.max(0, neededMatQty - deliveredMatQty);
      const warehouseQty = findWarehouseStock(company.id, item.name);
      const toOrderQty = Math.max(0, missingMatQty - (warehouseQty ?? 0));
      return {
        item,
        applicableCount: applicableClients.length,
        totalPoolCount: standardClients.length,
        neededMatQty,
        deliveredMatQty,
        missingMatQty,
        warehouseQty,
        toOrderQty
      };
    });
    return { shouldShow: true, visibleItems, eligibleClients, expectedKits, delivKits, itemStats };
  };

  const handleRealignHomyIdeaDeliveries = () => {
    if (!setDeliveries) return;
    const homyUpdates = (Array.isArray(updates) ? updates : []).filter((u) =>
      (u?.title || '').toLowerCase().includes('homy idea')
    );
    if (homyUpdates.length === 0) {
      window.alert('Nessun aggiornamento "Homy Idea" trovato.');
      return;
    }
    if (
      !window.confirm(
        'Vuoi riallineare i nomi dei materiali nelle consegne già salvate per "Homy Idea" (senza toccare il Magazzino)?'
      )
    ) {
      return;
    }

    const homyUpdateMap = new Map(homyUpdates.map((u) => [u.id, u]));
    let updatedDeliveriesCount = 0;

    setDeliveries((prev) =>
      (Array.isArray(prev) ? prev : []).map((d) => {
        const upd = homyUpdateMap.get(d.updateId);
        if (!upd || !Array.isArray(d.deliveredMaterials)) return d;

        const updItems = Array.isArray(upd.contentItems) ? upd.contentItems : [];
        const findUpdItemByName = (targetName) =>
          updItems.find(
            (it) => (it?.name || '').trim().toLowerCase() === targetName.trim().toLowerCase()
          );

        let changed = false;
        const expandedMaterials = [];

        d.deliveredMaterials.forEach((m) => {
          const clean = String(m?.name || '')
            .replace(/×/g, '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');

          let targets = null;
          if (clean === '1 catalogo' || clean === 'catalogo') {
            targets = ['Fotografico Homy Idea'];
          } else if (clean.includes('vetro grigio') && clean.includes('specchio grigio')) {
            targets = ['Vetro Grigio', 'Specchio Grigio'];
          } else if (
            clean.includes('mazzetta laccati') &&
            clean.includes('travertino') &&
            clean.includes('arabescato') &&
            clean.includes('clay dark')
          ) {
            targets = ['Laccato', 'Travertino Tivoli', 'Arabescato', 'Clay Dark'];
          }

          if (targets) {
            changed = true;
            targets.forEach((newName, idx) => {
              const matchedUpdItem = findUpdItemByName(newName);
              expandedMaterials.push({
                ...m,
                id: matchedUpdItem?.id || `${m.id || 'mat'}_${idx}`,
                name: newName,
                linkedEquipment: matchedUpdItem?.linkedEquipment ?? m.linkedEquipment ?? '',
                unitQty: Number(m.unitQty) || 1,
                deliveredQty: m.deliveredQty !== undefined ? Number(m.deliveredQty) : Number(d.quantity) || 1
              });
            });
          } else {
            expandedMaterials.push(m);
          }
        });

        if (!changed) return d;
        updatedDeliveriesCount += 1;
        return {
          ...d,
          deliveredMaterials: expandedMaterials
        };
      })
    );

    setRealignNotice(
      updatedDeliveriesCount > 0
        ? `Riallineamento completato su ${updatedDeliveriesCount} consegne "Homy Idea" (Magazzino invariato).`
        : 'Nessuna consegna "Homy Idea" con vecchi nomi da riallineare.'
    );
    setTimeout(() => setRealignNotice(''), 6000);
  };

  const handleExport = () => {
    if (fabbisognoMode === 'custom') {
      const headers = [
        'Tipologia',
        'Azienda',
        'Cliente',
        'Provincia',
        'Agente',
        'Kit',
        'Supporti Personalizzati',
        'Totale Pezzi Pers.'
      ];
      const rows = [];
      displayedCompanies.forEach((comp) => {
        const compCustomClients = clients
          .filter((c) => c.companyIds?.includes(comp.id) && isCompanyCustomPricingForClient(c, comp.id))
          .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        compCustomClients.forEach((cl) => {
          const persSupports = getClientCustomSupportsList(cl, comp);
          const kitQty = Math.max(1, Number(cl.companyConfigs?.[comp.id]?.quantity) || 1);
          const agentName = agentById.get(cl.agentId)?.name || 'N.D.';
          const materialsSummary = persSupports.map((s) => `${s.qty}x ${s.name}`).join(', ');
          const totalPieces = persSupports.reduce((sum, s) => sum + s.qty, 0);
          rows.push([
            'Personalizzati',
            comp.name,
            cl.name || '',
            cl.province || '',
            agentName,
            kitQty,
            materialsSummary || 'Nessun supporto attivo',
            totalPieces
          ]);
        });
      });
      exportToExcelCSV('Fabbisogno_Aggiornamenti_Personalizzati', headers, rows);
      return;
    }

    const headers = [
      'Tipologia',
      'Anno',
      'Azienda',
      'Catalogo',
      'Materiale',
      'Clienti',
      'Necessari',
      'Consegnati',
      'Mancanti',
      'In Magazzino',
      'Da Ordinare'
    ];
    const rows = [];
    displayedCompanies.forEach((comp) => {
      updates
        .filter(
          (u) =>
            u.companyId === comp.id &&
            (selectedYearFolder === 'all' || String(u.year || new Date().getFullYear()) === selectedYearFolder)
        )
        .forEach((upd) => {
          const stats = computeUpdateRequirements(upd, comp, 'standard');
          if (!stats.shouldShow) return;
          const updYear = upd.year || new Date().getFullYear();
          if (stats.itemStats.length > 0) {
            stats.itemStats.forEach((st) => {
              rows.push([
                'Standard',
                updYear,
                comp.name,
                upd.title,
                st.item.name,
                st.applicableCount,
                st.neededMatQty,
                st.deliveredMatQty,
                st.missingMatQty,
                st.warehouseQty !== null ? st.warehouseQty : '—',
                st.toOrderQty
              ]);
            });
          } else {
            const missingKits = Math.max(0, stats.expectedKits - stats.delivKits);
            const whQty = findWarehouseStock(comp.id, upd.title);
            const toOrder = Math.max(0, missingKits - (whQty ?? 0));
            rows.push([
              'Standard',
              updYear,
              comp.name,
              upd.title,
              upd.title,
              stats.eligibleClients.length,
              stats.expectedKits,
              stats.delivKits,
              missingKits,
              whQty !== null ? whQty : '—',
              toOrder
            ]);
          }
        });
    });
    exportToExcelCSV('Fabbisogno_Aggiornamenti_Standard', headers, rows);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-slate-900 text-base mr-2">Fabbisogno Totale per Azienda</h3>
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setFabbisognoMode('standard')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  fabbisognoMode === 'standard'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Fabbisogno Standard
              </button>
              <button
                type="button"
                onClick={() => setFabbisognoMode('custom')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  fabbisognoMode === 'custom'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-purple-700'
                }`}
              >
                <span>Fabbisogno Personalizzati</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    fabbisognoMode === 'custom' ? 'bg-purple-500 text-white' : 'bg-purple-100 text-purple-700'
                  }`}
                >
                  {customPairsCount}
                </span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedYearFolder}
              onChange={(e) => setSelectedYearFolder(e.target.value)}
              className="text-xs p-2 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="all">Tutti gli Anni</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Anno {yr}
                </option>
              ))}
            </select>
            <select
              value={selectedCompanyFilter}
              onChange={(e) => setSelectedCompanyFilter(e.target.value)}
              className="text-xs p-2 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="">Tutte le Aziende</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRealignHomyIdeaDeliveries}
              className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold rounded-xl flex items-center space-x-1.5 transition-colors"
              title="Aggiorna i vecchi nomi materiale nelle consegne Homy Idea già salvate senza modificare il Magazzino"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Riallinea Consegne Homy Idea</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Esporta Excel ({fabbisognoMode === 'custom' ? 'Personalizzati' : 'Standard'})</span>
            </button>
          </div>
        </div>
        {realignNotice && (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 font-bold">
            {realignNotice}
          </div>
        )}
        {fabbisognoMode === 'custom' ? (
          <div className="text-xs text-purple-800 bg-purple-50 border border-purple-200 rounded-xl px-3 py-2 font-medium">
            Stai visualizzando esclusivamente le righe vincolate a supporti marcati come <strong>Pers.</strong> nella dotazione dei clienti (escluse dal Fabbisogno Standard e dallo scarico Magazzino).
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            Esclude automaticamente solo le righe vincolate a supporti marcati come <strong>Pers.</strong> nella dotazione del singolo cliente.
          </div>
        )}
      </div>

      {fabbisognoMode === 'custom' && displayedCompanies.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Nessun cliente con flag <strong>Listini Personalizzati</strong> attivo per i filtri selezionati.
        </div>
      )}

      {displayedCompanies.map((company) => {
        const allCompClients = (Array.isArray(clients) ? clients : []).filter(
          (c) => Array.isArray(c?.companyIds) && c.companyIds.includes(company.id)
        );
        const customCompClientsCount = allCompClients.filter((c) =>
          isCompanyCustomPricingForClient(c, company.id)
        ).length;
        const companyClients =
          fabbisognoMode === 'custom'
            ? allCompClients.filter((c) => isCompanyCustomPricingForClient(c, company.id))
            : allCompClients.filter((c) => !isCompanyCustomPricingForClient(c, company.id));
        const totalExpected = companyClients.reduce(
          (sum, cl) => sum + Math.max(1, Number(cl.companyConfigs?.[company.id]?.quantity) || 1),
          0
        );
        const companyUpdates = updates.filter(
          (u) =>
            u.companyId === company.id &&
            (selectedYearFolder === 'all' || String(u.year || new Date().getFullYear()) === selectedYearFolder)
        );
        const renderedUpdates = companyUpdates
          .map((upd) => ({ upd, stats: computeUpdateRequirements(upd, company, fabbisognoMode) }))
          .filter(({ stats }) => stats.shouldShow);

        return (
          <div key={company.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div
              className={`${
                fabbisognoMode === 'custom' ? 'bg-purple-950' : 'bg-slate-900'
              } text-white p-4 flex justify-between items-center`}
            >
              <div>
                <div className="font-bold text-base flex items-center gap-2">
                  <span>{company.name}</span>
                  {fabbisognoMode === 'custom' && (
                    <span className="text-[10px] font-bold bg-purple-500/30 border border-purple-400/40 text-purple-100 px-2 py-0.5 rounded-full">
                      Personalizzati
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300">
                  {fabbisognoMode === 'custom'
                    ? `${companyClients.length} clienti personalizzati`
                    : `${companyClients.length} clienti standard${customCompClientsCount > 0 ? ` (${customCompClientsCount} personalizzati esclusi)` : ''}`}
                </div>
              </div>
              <div className="text-sm font-black bg-indigo-600/30 px-3 py-1.5 rounded-xl">
                {totalExpected} Kit Totali
              </div>
            </div>
            {fabbisognoMode === 'custom' && (
              <div className="p-4 border-b border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider">
                    Dettaglio Clienti &amp; Supporti Personalizzati ({companyClients.length})
                  </h4>
                </div>
                <div className="overflow-x-auto rounded-xl border border-purple-100">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-purple-50 text-purple-900 font-bold text-[11px] uppercase">
                      <tr>
                        <th className="px-3 py-2">Cliente</th>
                        <th className="px-3 py-2">Prov.</th>
                        <th className="px-3 py-2">Agente</th>
                        <th className="px-3 py-2 text-center">Kit</th>
                        <th className="px-3 py-2">Materiali / Supporti Personalizzati</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {[...companyClients]
                        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                        .map((cl) => {
                          const persSupports = getClientCustomSupportsList(cl, company);
                          const kitQty = Math.max(1, Number(cl.companyConfigs?.[company.id]?.quantity) || 1);
                          const agentName = agentById.get(cl.agentId)?.name || '—';
                          return (
                            <tr key={cl.id} className="hover:bg-purple-50/30">
                              <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">
                                {cl.name}
                              </td>
                              <td className="px-3 py-2 text-slate-600 font-semibold whitespace-nowrap">
                                {cl.province || '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                {agentName}
                              </td>
                              <td className="px-3 py-2 text-center font-black text-purple-700 whitespace-nowrap">
                                {kitQty}
                              </td>
                              <td className="px-3 py-2">
                                {persSupports.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {persSupports.map((sup) => (
                                      <span
                                        key={sup.name}
                                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-200 text-[11px] font-bold"
                                      >
                                        {sup.qty}x {sup.name}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Nessun supporto attivo
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(fabbisognoMode !== 'custom' || renderedUpdates.length > 0) && (
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {renderedUpdates.map(({ upd, stats }) => {
                const { visibleItems, expectedKits: updateExpectedKits, delivKits, itemStats } = stats;

                return (
                  <div key={upd.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                    <div className="font-bold text-sm">
                      {upd.title} ({upd.year || new Date().getFullYear()})
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center bg-white p-2 rounded-lg border border-slate-200 text-xs">
                      <div>
                        <div className="text-slate-400 font-bold">Necessari</div>
                        <div className="font-black">{updateExpectedKits}</div>
                      </div>
                      <div>
                        <div className="text-emerald-600 font-bold">Consegnati</div>
                        <div className="font-black text-emerald-600">{delivKits}</div>
                      </div>
                      <div>
                        <div className="text-amber-600 font-bold">Mancanti</div>
                        <div className="font-black text-amber-600">
                          {Math.max(0, updateExpectedKits - delivKits)}
                        </div>
                      </div>
                    </div>

                    {visibleItems.length > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">
                          Fabbisogno Materiali (filtrato per dotazione):
                        </div>
                        <div className="divide-y divide-slate-100">
                          {itemStats.map(({ item, applicableCount, totalPoolCount, neededMatQty, deliveredMatQty, missingMatQty, warehouseQty, toOrderQty }) => {

                            return (
                              <div
                                key={item.id}
                                className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                              >
                                <div className="flex items-center flex-wrap gap-1 min-w-0">
                                  <span className="font-bold text-slate-800">{item.name}</span>
                                  {item.linkedEquipment && (
                                    <span className="text-[9px] bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded font-bold">
                                      🔗 {item.linkedEquipment}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400">
                                    ({applicableCount}/{totalPoolCount} clienti)
                                  </span>
                                </div>
                                <div className="flex items-center flex-wrap gap-2 font-bold flex-shrink-0">
                                  <span className="text-slate-700" title="Necessari">
                                    Nec: {neededMatQty}
                                  </span>
                                  <span className="text-emerald-600" title="Consegnati">
                                    Cons: {deliveredMatQty}
                                  </span>
                                  <span
                                    className={missingMatQty > 0 ? 'text-amber-600' : 'text-slate-400'}
                                    title="Mancanti"
                                  >
                                    Manc: {missingMatQty}
                                  </span>
                                  {fabbisognoMode === 'standard' && (
                                    <>
                                      <span className="text-slate-500" title="Giacenza Standard in Magazzino">
                                        Mag: {warehouseQty !== null ? warehouseQty : '—'}
                                      </span>
                                      {(warehouseQty ?? 0) >= missingMatQty ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                          OK
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                          Da ordinare: {toOrderQty}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DeliveryRegistryTab({
  agents,
  companies,
  updates,
  clients,
  deliveries,
  setDeliveries,
  onRestoreWarehouseFromDelivery
}) {
  const [selectedYearFolder, setSelectedYearFolder] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [companyFilter, setCompanyFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');

  const availableYears = useMemo(() => {
    const s = new Set();
    updates.forEach((u) => s.add(String(u.year || new Date().getFullYear())));
    return Array.from(s).sort((a, b) => Number(b) - Number(a));
  }, [updates]);

  const unifiedRows = useMemo(() => {
    const rows = [];
    updates.forEach((upd) => {
      const updYear = String(upd.year || new Date().getFullYear());
      const comp = companies.find((c) => c.id === upd.companyId);
      clients
        .filter((cl) => cl.companyIds?.includes(upd.companyId))
        .forEach((cl) => {
          const ag = agents.find((a) => a.id === cl.agentId || a.name === cl.agentId);
          const deliv = deliveries.find(
            (d) => d.clientId === cl.id && d.updateId === upd.id && d.delivered
          );
          const expectedQty = cl.companyConfigs?.[upd.companyId]?.quantity
            ? Math.max(1, Number(cl.companyConfigs[upd.companyId].quantity))
            : 1;
          rows.push({
            rowKey: `${upd.id}_${cl.id}`,
            year: updYear,
            status: deliv ? 'delivered' : 'missing',
            delivery: deliv || null,
            client: cl,
            agent: ag || null,
            company: comp || null,
            update: upd,
            expectedQty,
            deliveredQty: deliv ? Number(deliv.quantity) || 1 : 0,
            deliveredMaterials: deliv?.deliveredMaterials || [],
            deliveredAt: deliv?.deliveredAt || null,
            notes: deliv?.notes || '',
            alert: deliv ? !!deliv.alert : false
          });
        });
    });

    return rows.filter((r) => {
      if (selectedYearFolder !== 'all' && r.year !== selectedYearFolder) return false;
      if (statusFilter === 'delivered' && r.status !== 'delivered') return false;
      if (statusFilter === 'missing' && r.status !== 'missing') return false;
      if (companyFilter && r.company?.id !== companyFilter) return false;
      if (agentFilter && r.agent?.id !== agentFilter) return false;
      if (searchInput.trim()) {
        const q = searchInput.trim().toLowerCase();
        const hay = `${r.client?.name} ${r.client?.province} ${r.agent?.name} ${r.company?.name} ${r.update?.title} ${r.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [updates, companies, clients, agents, deliveries, selectedYearFolder, statusFilter, companyFilter, agentFilter, searchInput]);

  const handleDeleteDelivery = (deliveryId) => {
    const target = deliveries.find((d) => d.id === deliveryId);
    if (target && onRestoreWarehouseFromDelivery) onRestoreWarehouseFromDelivery(target);
    setDeliveries((prev) => prev.filter((d) => d.id !== deliveryId));
  };

  const handleExport = () => {
    const headers = ['Anno', 'Stato', 'Cliente', 'Prov', 'Azienda', 'Catalogo', 'Agente', 'Data', 'Spettanti', 'Consegnati', 'Note'];
    const rows = unifiedRows.map((r) => [
      r.year,
      r.status === 'delivered' ? 'Consegnato' : 'Mancante',
      r.client?.name || '',
      r.client?.province || '',
      r.company?.name || '',
      r.update?.title || '',
      r.agent?.name || '',
      r.status === 'delivered' ? formatDisplayDate(r.deliveredAt) : 'In attesa',
      r.expectedQty,
      r.status === 'delivered' ? r.deliveredQty : 0,
      r.notes
    ]);
    exportToExcelCSV('Registro_Consegne', headers, rows);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Cerca cliente, agente, azienda..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
          <select
            value={selectedYearFolder}
            onChange={(e) => setSelectedYearFolder(e.target.value)}
            className="py-2 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          >
            <option value="all">Tutti gli Anni</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Anno {yr}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="py-2 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          >
            <option value="all">Tutti ({unifiedRows.length})</option>
            <option value="delivered">Solo Consegnati</option>
            <option value="missing">Solo Mancanti</option>
          </select>
          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="py-2 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          >
            <option value="">Tutte le Aziende</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="py-2 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          >
            <option value="">Tutti gli Agenti</option>
            {agents
              .filter((a) => a.role === 'agent')
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            className="px-3.5 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Esporta Excel</span>
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase">
            <tr>
              <th className="p-3">Stato</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Azienda / Catalogo</th>
              <th className="p-3">Agente</th>
              <th className="p-3">Data</th>
              <th className="p-3">Materiali</th>
              <th className="p-3">Note / Alert</th>
              <th className="p-3 text-right">Azioni</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {unifiedRows.map((row) => (
              <tr key={row.rowKey} className={row.status === 'delivered' ? '' : 'bg-amber-50/30'}>
                <td className="p-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      row.status === 'delivered'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {row.status === 'delivered' ? 'Consegnato' : 'Mancante'}
                  </span>
                </td>
                <td className="p-3 font-bold">
                  {row.client?.name} ({row.client?.province})
                </td>
                <td className="p-3">
                  {row.company?.name} - <strong>{row.update?.title}</strong>
                </td>
                <td className="p-3">{row.agent?.name || '-'}</td>
                <td className="p-3">
                  {row.status === 'delivered' ? formatDisplayDate(row.deliveredAt) : 'In attesa'}
                </td>
                <td className="p-3">
                  {row.status === 'delivered' ? (
                    <div>
                      <strong>{row.deliveredQty} kit</strong>
                      {row.deliveredMaterials.map((m, i) => (
                        <span key={i} className="ml-1 px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px]">
                          {m.deliveredQty}x {m.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span>Spettanti: {row.expectedQty}</span>
                  )}
                </td>
                <td className="p-3">
                  {row.alert && (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded mr-1">
                      Alert
                    </span>
                  )}
                  {row.notes || '-'}
                </td>
                <td className="p-3 text-right">
                  {row.status === 'delivered' && (
                    <button
                      onClick={() => handleDeleteDelivery(row.delivery.id)}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function WarehouseQtyCell({ value, onAdjust, onCommit, variant = 'standard' }) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDraft = () => {
    const parsed = parseInt(draft, 10);
    const safeVal = isNaN(parsed) ? 0 : Math.max(0, parsed);
    setDraft(String(safeVal));
    if (safeVal !== value) {
      onCommit(safeVal);
    }
  };

  const isCustom = variant === 'custom';
  const btnCls = isCustom
    ? 'w-7 h-7 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 rounded font-bold transition-colors'
    : 'w-7 h-7 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded font-bold transition-colors';
  const inputCls = isCustom
    ? 'w-14 h-7 text-center font-black text-xs text-purple-800 bg-purple-50/50 border border-purple-200 rounded focus:outline-none focus:ring-2 focus:ring-purple-400'
    : 'w-14 h-7 text-center font-black text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-indigo-400';

  return (
    <div className="inline-flex items-center space-x-1.5">
      <button type="button" onClick={() => onAdjust(-1)} className={btnCls}>
        -
      </button>
      <input
        type="number"
        min="0"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        className={inputCls}
      />
      <button type="button" onClick={() => onAdjust(+1)} className={btnCls}>
        +
      </button>
    </div>
  );
}

function WarehouseManagerTab({ companies, updates, warehouseItems, setWarehouseItems }) {
  const [companyId, setCompanyId] = useState('');
  const [materialName, setMaterialName] = useState('');
  const [quantity, setQuantity] = useState(10);
  const [stockType, setStockType] = useState('standard'); // 'standard' | 'custom'
  const [notes, setNotes] = useState('');

  const [searchFilter, setSearchFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('all'); // 'all' | 'standard' | 'custom'
  const [companyFilter, setCompanyFilter] = useState(''); // '' | '__generic__' | company.id
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'available' | 'low' | 'out'
  const [groupByCompany, setGroupByCompany] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState({});

  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editingNoteValue, setEditingNoteValue] = useState('');

  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const suggestedMaterialNames = useMemo(() => {
    const set = new Set();
    updates.forEach((u) => {
      if (u.title) set.add(u.title);
      (u.contentItems || []).forEach((it) => {
        if (it.name) set.add(it.name);
      });
    });
    return Array.from(set);
  }, [updates]);

  const handleAddStockItem = (e) => {
    e.preventDefault();
    if (!materialName.trim()) return;
    const cleanName = materialName.trim();
    const qtyToAdd = Math.max(0, parseInt(quantity, 10) || 0);
    const isCustomStock = stockType === 'custom';

    const existingIndex = warehouseItems.findIndex(
      (w) =>
        (w.name || '').trim().toLowerCase() === cleanName.toLowerCase() &&
        (w.companyId || '') === (companyId || '')
    );

    if (existingIndex >= 0) {
      const updated = [...warehouseItems];
      const prevItem = updated[existingIndex];
      updated[existingIndex] = {
        ...prevItem,
        quantity: isCustomStock
          ? Number(prevItem.quantity) || 0
          : (Number(prevItem.quantity) || 0) + qtyToAdd,
        customQuantity: isCustomStock
          ? (Number(prevItem.customQuantity) || 0) + qtyToAdd
          : Number(prevItem.customQuantity) || 0,
        notes: notes.trim() || prevItem.notes,
        updatedAt: new Date().toISOString()
      };
      setWarehouseItems(updated);
    } else {
      setWarehouseItems((prev) => [
        {
          id: 'wh_' + Date.now(),
          companyId: companyId || '',
          name: cleanName,
          quantity: isCustomStock ? 0 : qtyToAdd,
          customQuantity: isCustomStock ? qtyToAdd : 0,
          notes: notes.trim(),
          updatedAt: new Date().toISOString()
        },
        ...prev
      ]);
    }
    setMaterialName('');
    setQuantity(10);
    setNotes('');
  };

  const handleAdjustQuantity = (id, delta, field = 'quantity') => {
    setWarehouseItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              [field]: Math.max(0, (Number(item[field]) || 0) + delta),
              updatedAt: new Date().toISOString()
            }
          : item
      )
    );
  };

  const handleSetExactQuantity = (id, exactVal, field = 'quantity') => {
    const safeVal = Math.max(0, parseInt(exactVal, 10) || 0);
    setWarehouseItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              [field]: safeVal,
              updatedAt: new Date().toISOString()
            }
          : item
      )
    );
  };

  const handleSaveItemNote = (id) => {
    const trimmed = editingNoteValue.trim();
    setWarehouseItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, notes: trimmed, updatedAt: new Date().toISOString() }
          : item
      )
    );
    setEditingNoteId(null);
    setEditingNoteValue('');
  };

  const lowStockItems = useMemo(
    () => warehouseItems.filter((w) => Number(w.quantity) < 5),
    [warehouseItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return warehouseItems.filter((item) => {
      const qty = Number(item.quantity) || 0;
      const customQty = Number(item.customQuantity) || 0;

      if (stockFilter === 'custom' && customQty <= 0) return false;
      if (stockFilter === 'standard' && qty <= 0) return false;

      if (companyFilter === '__generic__' && item.companyId) return false;
      if (companyFilter && companyFilter !== '__generic__' && item.companyId !== companyFilter) {
        return false;
      }

      const statusQty = stockFilter === 'custom' ? customQty : qty;
      if (statusFilter === 'available' && statusQty < 5) return false;
      if (statusFilter === 'low' && (statusQty === 0 || statusQty >= 5)) return false;
      if (statusFilter === 'out' && statusQty > 0) return false;

      if (q) {
        const compName = (companyById.get(item.companyId)?.name || '').toLowerCase();
        if (
          !(item.name || '').toLowerCase().includes(q) &&
          !(item.notes || '').toLowerCase().includes(q) &&
          !compName.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [warehouseItems, stockFilter, companyFilter, statusFilter, searchFilter, companyById]);

  const groupedSections = useMemo(() => {
    const map = new Map();
    filteredItems.forEach((item) => {
      const key = item.companyId || '__generic__';
      if (!map.has(key)) {
        const comp = item.companyId ? companyById.get(item.companyId) : null;
        map.set(key, {
          key,
          label: comp ? comp.name : 'Generico / Tutte le Aziende',
          items: []
        });
      }
      map.get(key).items.push(item);
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a.key === '__generic__') return 1;
      if (b.key === '__generic__') return -1;
      return a.label.localeCompare(b.label, 'it', { sensitivity: 'base' });
    });
  }, [filteredItems, companyById]);

  const renderWarehouseRow = (item) => {
    const comp = companyById.get(item.companyId);
    const qty = Number(item.quantity) || 0;
    const customQty = Number(item.customQuantity) || 0;
    const isOut = qty === 0;
    const isLow = qty > 0 && qty < 5;
    const isEditingNote = editingNoteId === item.id;

    return (
      <tr key={item.id} className={isOut || isLow ? 'bg-rose-50/60' : 'hover:bg-slate-50/80'}>
        <td className="p-3">
          <div className={`font-bold ${isOut || isLow ? 'text-rose-700' : 'text-slate-900'}`}>
            {item.name}
          </div>
          {isEditingNote ? (
            <div className="mt-1 flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={editingNoteValue}
                onChange={(e) => setEditingNoteValue(e.target.value)}
                onBlur={() => handleSaveItemNote(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveItemNote(item.id);
                  } else if (e.key === 'Escape') {
                    setEditingNoteId(null);
                    setEditingNoteValue('');
                  }
                }}
                placeholder="Note / Scaffale..."
                className="px-2 py-0.5 text-[11px] bg-white border border-indigo-300 rounded-md w-48 focus:outline-none focus:ring-1 focus:ring-indigo-400"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingNoteId(item.id);
                setEditingNoteValue(item.notes || '');
              }}
              className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 group text-left"
              title="Clicca per modificare Note / Scaffale"
            >
              <span className={item.notes ? 'text-slate-500' : 'text-slate-400 italic'}>
                {item.notes ? item.notes : 'Aggiungi nota / scaffale'}
              </span>
              <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-indigo-600 flex-shrink-0" />
            </button>
          )}
        </td>
        <td className="p-3 text-slate-600">{comp ? comp.name : 'Generico'}</td>
        <td className="p-3 text-center">
          <WarehouseQtyCell
            value={qty}
            variant="standard"
            onAdjust={(delta) => handleAdjustQuantity(item.id, delta, 'quantity')}
            onCommit={(val) => handleSetExactQuantity(item.id, val, 'quantity')}
          />
        </td>
        <td className="p-3 text-center">
          <WarehouseQtyCell
            value={customQty}
            variant="custom"
            onAdjust={(delta) => handleAdjustQuantity(item.id, delta, 'customQuantity')}
            onCommit={(val) => handleSetExactQuantity(item.id, val, 'customQuantity')}
          />
        </td>
        <td className="p-3">
          {isOut ? (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-200 text-rose-800">
              Esaurito (0 pz)
            </span>
          ) : isLow ? (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
              Scorta bassa (&lt; 5 pz)
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">
              Disponibile
            </span>
          )}
        </td>
        <td className="p-3 text-right">
          <button
            type="button"
            onClick={() => setWarehouseItems((prev) => prev.filter((w) => w.id !== item.id))}
            className="p-1.5 text-rose-500 hover:bg-rose-100 rounded-lg"
            title="Elimina articolo"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      {lowStockItems.length > 0 && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="text-xs text-rose-800">
            <strong>Attenzione ({lowStockItems.length} articoli sotto 5 pz):</strong>{' '}
            {lowStockItems.map((i) => `${i.name} (${i.quantity} pz)`).join(', ')}
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'low' ? 'all' : 'low')}
            className="px-3 py-1.5 bg-rose-600 text-white text-xs font-bold rounded-xl flex-shrink-0"
          >
            {statusFilter === 'low' ? 'Mostra Tutto' : 'Solo Scorte Basse'}
          </button>
        </div>
      )}

      <form onSubmit={handleAddStockItem} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 text-base">Carico Materiali a Magazzino</h3>
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => {
                setStockType('standard');
                if (stockFilter === 'custom') setStockFilter('all');
              }}
              className={`px-3 py-1 rounded-lg font-bold transition-all ${
                stockType === 'standard'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Giacenza Standard
            </button>
            <button
              type="button"
              onClick={() => {
                setStockType('custom');
                setStockFilter('custom');
              }}
              className={`px-3 py-1 rounded-lg font-bold transition-all ${
                stockType === 'custom'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-purple-700'
              }`}
            >
              Giacenza Personalizzati (Pers.)
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <select
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="sm:col-span-3 p-2.5 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">-- Generico / Tutte --</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            list="warehouse-suggestions"
            placeholder="Nome materiale (es. Catalogo, Listino)"
            value={materialName}
            onChange={(e) => setMaterialName(e.target.value)}
            className="sm:col-span-4 p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <datalist id="warehouse-suggestions">
            {suggestedMaterialNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <input
            type="number"
            required
            min="0"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="sm:col-span-2 p-2.5 text-xs border border-slate-200 rounded-xl font-bold text-center"
          />
          <input
            type="text"
            placeholder="Note / Scaffale"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="sm:col-span-3 p-2.5 text-xs border border-slate-200 rounded-xl"
          />
        </div>
        <button type="submit" className="px-5 py-2.5 bg-indigo-600 text-white text-xs font-bold rounded-xl">
          + Carica a Magazzino
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sm text-slate-900">
              Giacenze ({filteredItems.length})
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-[11px]">
                {[
                  { id: 'all', label: 'Tutti' },
                  { id: 'standard', label: 'Solo Standard' },
                  { id: 'custom', label: 'Solo Personalizzati' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStockFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                      stockFilter === opt.id
                        ? opt.id === 'custom'
                          ? 'bg-purple-600 text-white shadow-2xs'
                          : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setGroupByCompany((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1.5 ${
                  groupByCompany
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Raggruppa per Azienda</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cerca materiale, nota o azienda..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="text-xs p-1.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="">Tutte le Aziende</option>
              <option value="__generic__">Generico / Tutte</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs p-1.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="all">Tutti gli Stati</option>
              <option value="available">Disponibile (≥ 5)</option>
              <option value="low">Scorta bassa (1–4)</option>
              <option value="out">Esaurito (0)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Nessun materiale trovato con i filtri selezionati.
            </div>
          ) : groupByCompany ? (
            <div className="divide-y divide-slate-200">
              {groupedSections.map((group) => {
                const isCollapsed = Boolean(collapsedGroups[group.key]);
                return (
                  <div key={group.key}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      className="w-full px-4 py-2.5 bg-slate-100/80 hover:bg-slate-100 flex items-center justify-between text-left transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-indigo-600" />
                        <span className="font-bold text-xs text-slate-900">{group.label}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                          {group.items.length}{' '}
                          {group.items.length === 1 ? 'materiale' : 'materiali'}
                        </span>
                      </div>
                      {isCollapsed ? (
                        <ChevronDown className="w-4 h-4 text-slate-500" />
                      ) : (
                        <ChevronUp className="w-4 h-4 text-slate-500" />
                      )}
                    </button>
                    {!isCollapsed && (
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
                          <tr>
                            <th className="p-3">Materiale &amp; Note</th>
                            <th className="p-3">Azienda</th>
                            <th className="p-3 text-center">Giacenza Standard</th>
                            <th className="p-3 text-center text-purple-700">Giacenza Personalizzati</th>
                            <th className="p-3">Stato</th>
                            <th className="p-3 text-right">Azioni</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {group.items.map(renderWarehouseRow)}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase">
                <tr>
                  <th className="p-3">Materiale &amp; Note</th>
                  <th className="p-3">Azienda</th>
                  <th className="p-3 text-center">Giacenza Standard</th>
                  <th className="p-3 text-center text-purple-700">Giacenza Personalizzati</th>
                  <th className="p-3">Stato</th>
                  <th className="p-3 text-right">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map(renderWarehouseRow)}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function AlertsTab({
  agents,
  companies,
  updates,
  clients,
  setClients,
  deliveries,
  setDeliveries,
  missingReports = [],
  setMissingReports
}) {
  const [missingStatusFilter, setMissingStatusFilter] = useState('all'); // 'all' | 'da_evadere' | 'in_consegna' | 'resolved'
  const alertDeliveries = deliveries.filter((d) => d.delivered && d.alert);

  const normalizeMissingStatus = (status) => {
    if (status === 'in_consegna') return 'in_consegna';
    if (status === 'resolved' || status === 'consegnato') return 'resolved';
    return 'da_evadere';
  };

  const handleResolveAlert = (id) => {
    setDeliveries((prev) => prev.map((d) => (d.id === id ? { ...d, alertResolved: true } : d)));
  };

  const handleSendMissingToAgent = (id) => {
    if (!setMissingReports) return;
    setMissingReports((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, status: 'in_consegna', officeDispatchedAt: new Date().toISOString() }
          : r
      )
    );
  };

  const handleDeleteMissingReport = (id) => {
    if (!setMissingReports) return;
    setMissingReports((prev) => prev.filter((r) => r.id !== id));
  };

  const handleApplyQtyToClientMaster = (del) => {
    const update = updates.find((u) => u.id === del.updateId);
    const compId = update ? update.companyId : del.companyId;
    const newQty = Math.max(1, Number(del.quantity) || 1);

    if (compId && del.clientId) {
      setClients((prev) =>
        prev.map((c) => {
          if (c.id !== del.clientId) return c;
          const existingIds = Array.isArray(c.companyIds) ? c.companyIds : [];
          return {
            ...c,
            companyIds: existingIds.includes(compId) ? existingIds : [...existingIds, compId],
            companyConfigs: {
              ...(c.companyConfigs || {}),
              [compId]: { enabled: true, quantity: newQty }
            }
          };
        })
      );
    }
    setDeliveries((prev) =>
      prev.map((d) => (d.id === del.id ? { ...d, alertResolved: true, masterUpdated: true } : d))
    );
  };

  return (
    <div className="space-y-6">
      {/* Sezione 1: Segnalazioni Materiali / Campioni Mancanti dagli Agenti */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900 text-base">
              Segnalazioni Materiali / Campioni Mancanti ({missingReports.length})
            </h3>
            <p className="text-xs text-slate-400">
              Richieste di reintegro supporti fissi e singole finiture inviate dagli agenti
            </p>
          </div>
          {missingReports.some((r) => normalizeMissingStatus(r.status) === 'da_evadere') && (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
              {missingReports.filter((r) => normalizeMissingStatus(r.status) === 'da_evadere').length} da evadere
            </span>
          )}
        </div>

        {/* Barra filtri stato segnalazioni */}
        {(() => {
          const daEvadereCount = missingReports.filter(
            (r) => normalizeMissingStatus(r.status) === 'da_evadere'
          ).length;
          const inConsegnaCount = missingReports.filter(
            (r) => normalizeMissingStatus(r.status) === 'in_consegna'
          ).length;
          const resolvedCount = missingReports.filter(
            (r) => normalizeMissingStatus(r.status) === 'resolved'
          ).length;
          const filteredMissingReports =
            missingStatusFilter === 'all'
              ? missingReports
              : missingReports.filter(
                  (r) => normalizeMissingStatus(r.status) === missingStatusFilter
                );

          return (
            <>
              <div className="flex flex-wrap items-center gap-1.5 pb-1">
                <button
                  type="button"
                  onClick={() => setMissingStatusFilter('all')}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    missingStatusFilter === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Tutti ({missingReports.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMissingStatusFilter('da_evadere')}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    missingStatusFilter === 'da_evadere'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  Da evadere ({daEvadereCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMissingStatusFilter('in_consegna')}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    missingStatusFilter === 'in_consegna'
                      ? 'bg-amber-500 text-white border-amber-600'
                      : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                  }`}
                >
                  In consegna ad agente ({inConsegnaCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMissingStatusFilter('resolved')}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    missingStatusFilter === 'resolved'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  Consegnati ({resolvedCount})
                </button>
              </div>

              {filteredMissingReports.length === 0 ? (
                <p className="text-center py-6 text-slate-400 text-sm">
                  {missingReports.length === 0
                    ? 'Nessuna segnalazione di materiali mancanti inviata dagli agenti.'
                    : 'Nessuna segnalazione in questo stato.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredMissingReports.map((rep) => {
                    const client = clients.find((c) => c.id === rep.clientId);
                    const agent = agents.find(
                      (a) => a.id === rep.agentId || a.name === rep.agentName
                    );
                    const normStatus = normalizeMissingStatus(rep.status);
                    const isDaEvadere = normStatus === 'da_evadere';
                    const isInConsegna = normStatus === 'in_consegna';
                    const isResolved = normStatus === 'resolved';
                    const itemsList = Array.isArray(rep.items) ? rep.items : [];

                    // Raggruppa gli elementi mancanti per azienda
                    const byCompany = {};
                    itemsList.forEach((it) => {
                      const cKey = it.companyId || it.companyName || 'other';
                      if (!byCompany[cKey]) {
                        const compObj = companies.find((c) => c.id === it.companyId);
                        byCompany[cKey] = {
                          companyName: compObj?.name || it.companyName || 'Azienda',
                          items: []
                        };
                      }
                      byCompany[cKey].items.push(it);
                    });

                    return (
                      <div
                        key={rep.id}
                        className={`py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                          isResolved ? 'opacity-75' : ''
                        }`}
                      >
                        <div className="space-y-2 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-slate-900">
                              {client?.name || rep.clientName || 'Cliente'}
                              {(client?.province || rep.clientProvince) &&
                                ` (${client?.province || rep.clientProvince})`}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                isResolved
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : isInConsegna
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {isResolved
                                ? 'Consegnato al cliente'
                                : isInConsegna
                                ? "In consegna all'agente"
                                : 'Da Reintegrare'}
                            </span>
                          </div>

                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3">
                            <span>
                              Agente:{' '}
                              <strong className="text-slate-700">
                                {agent?.name || rep.agentName || '-'}
                              </strong>
                            </span>
                            {rep.createdAt && (
                              <span>Segnalato il: {formatDisplayDate(rep.createdAt)}</span>
                            )}
                            {rep.officeDispatchedAt && (
                              <span className="text-amber-700 font-semibold">
                                Inviato ad agente il: {formatDisplayDate(rep.officeDispatchedAt)}
                              </span>
                            )}
                            {isResolved && rep.resolvedAt && (
                              <span className="text-emerald-600 font-semibold">
                                Consegnato il: {formatDisplayDate(rep.resolvedAt)}
                              </span>
                            )}
                          </div>

                          {/* Elenco dettagliato per azienda dei supporti e singole finiture mancanti */}
                          <div className="space-y-2 pt-1">
                            {Object.entries(byCompany).map(([cKey, group]) => (
                              <div
                                key={cKey}
                                className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 space-y-1.5"
                              >
                                <div className="text-[11px] font-bold text-indigo-700">
                                  {group.companyName}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {group.items.map((it, idx) => {
                                    const missingQty = Math.max(1, Number(it.missingQty) || 1);
                                    const maxQty = Math.max(missingQty, Number(it.maxQty) || 1);
                                    const isItemDone = Boolean(it.delivered) || isResolved;
                                    return (
                                      <span
                                        key={idx}
                                        className={`text-[11px] bg-white border px-2 py-0.5 rounded-lg font-semibold inline-flex items-center gap-1 ${
                                          isItemDone
                                            ? 'border-emerald-200 text-emerald-800'
                                            : 'border-rose-200 text-rose-800'
                                        }`}
                                      >
                                        {isItemDone && (
                                          <span className="text-emerald-600 font-bold">✓</span>
                                        )}
                                        <span
                                          className={`font-black ${
                                            isItemDone ? 'text-emerald-900' : 'text-rose-900'
                                          }`}
                                        >
                                          {missingQty}x
                                        </span>
                                        <span>
                                          {it.type === 'support'
                                            ? `Supporto completo: ${it.supportName}`
                                            : `${it.supportName} → ${it.categoryName}: ${it.finishName}`}
                                        </span>
                                        {maxQty > 1 && (
                                          <span className="text-[10px] text-slate-500 font-medium">
                                            (su {maxQty} in dotazione)
                                          </span>
                                        )}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>

                          {rep.notes && (
                            <div className="text-xs bg-amber-50 text-amber-900 p-2.5 rounded-xl border border-amber-200">
                              <strong>Note agente:</strong> {rep.notes}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {isDaEvadere && (
                            <button
                              type="button"
                              onClick={() => handleSendMissingToAgent(rep.id)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors"
                            >
                              Invia ad Agente / Pronto
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteMissingReport(rep.id)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                            title="Elimina segnalazione"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Sezione 2: Alert Materiali & Variazioni Quantità */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <h3 className="font-bold text-slate-900 text-base">
          Alert Materiali & Variazioni Quantità ({alertDeliveries.length})
        </h3>
        {alertDeliveries.length === 0 ? (
          <p className="text-center py-8 text-slate-400 text-sm">Nessun alert aperto.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {alertDeliveries.map((del) => {
              const client = clients.find((c) => c.id === del.clientId);
              const agent = agents.find((a) => a.id === del.agentId);
              const update = updates.find((u) => u.id === del.updateId);
              const company = companies.find((c) => c.id === (update ? update.companyId : del.companyId));
              const deliveredQty = Number(del.quantity) || 1;
              const currentMasterQty =
                company && client?.companyConfigs?.[company.id]?.quantity
                  ? Number(client.companyConfigs[company.id].quantity)
                  : 1;

              return (
                <div key={del.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold text-sm">
                      {client?.name} ({client?.province}){' '}
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded ml-1 ${
                          del.alertResolved ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {del.alertResolved ? 'Gestito' : 'Da Gestire'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Agente: <strong>{agent?.name}</strong> | {company?.name} - {update?.title} | Consegnati:{' '}
                      <strong>{deliveredQty} kit</strong>
                    </div>
                    {del.notes && (
                      <div className="text-xs bg-amber-50 text-amber-900 p-2 rounded-lg border border-amber-200">
                        {del.notes}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {currentMasterQty !== deliveredQty && (
                      <button
                        type="button"
                        onClick={() => handleApplyQtyToClientMaster(del)}
                        className="px-3 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold"
                      >
                        Aggiorna Anagrafica a {deliveredQty}
                      </button>
                    )}
                    {!del.alertResolved && (
                      <button
                        type="button"
                        onClick={() => handleResolveAlert(del.id)}
                        className="px-3 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-bold"
                      >
                        Marca Evaso
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setDeliveries((prev) =>
                          prev.map((d) => (d.id === del.id ? { ...d, alert: false } : d))
                        )
                      }
                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ClientsManagerTab({ agents, companies, updates, clients, setClients, setDeliveries }) {
  const getSupportCategories = (comp, supportName) => {
    const cats = comp?.equipmentCatalogs?.[supportName]?.categories;
    return Array.isArray(cats) ? cats : [];
  };

  const getSupportFinishQty = (cfg, supportName, supportQty, finId) =>
    getClientFinishQty(cfg, supportName, supportQty, finId);

  const getSupportFinishState = (cfg, supportName, supportQty, finId) =>
    getSupportFinishQty(cfg, supportName, supportQty, finId) > 0;

  const getSupportSamplesCounts = (cfg, comp, supportName, supportQty) => {
    const categories = getSupportCategories(comp, supportName);
    const total = categories.reduce(
      (sum, cat) => sum + (Array.isArray(cat.finishes) ? cat.finishes.length : 0),
      0
    );
    const active =
      Number(supportQty) <= 0
        ? 0
        : categories.reduce(
            (sum, cat) =>
              sum +
              (Array.isArray(cat.finishes)
                ? cat.finishes.filter((f) =>
                    getSupportFinishState(cfg, supportName, supportQty, f.id)
                  ).length
                : 0),
            0
          );
    return { active, total, categories };
  };

  // Stato form Nuovo Cliente
  const [name, setName] = useState('');
  const [province, setProvince] = useState('');
  const [agentId, setAgentId] = useState('');
  const [clientTags, setClientTags] = useState([]);
  const [companyConfigs, setCompanyConfigs] = useState({});

  // Stato modale Modifica Cliente
  const [editingClientId, setEditingClientId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editProvince, setEditProvince] = useState('');
  const [editAgentId, setEditAgentId] = useState('');
  const [editTags, setEditTags] = useState([]);
  const [editCompanyConfigs, setEditCompanyConfigs] = useState({});

  // Stato sotto-modale Dettaglio Campioni (categorie/finiture per supporto)
  const [samplesModal, setSamplesModal] = useState(null); // { target: 'new' | 'edit', compId, supportName }
  const [expandedSampleCats, setExpandedSampleCats] = useState({});

  // Stato scheda riepilogativa sola lettura "Vedi Dotazione"
  const [viewingClientId, setViewingClientId] = useState(null);
  const [syncNotice, setSyncNotice] = useState('');

  // Filtri tabella clienti
  const [searchFilter, setSearchFilter] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [customPricingFilter, setCustomPricingFilter] = useState(false);

  const fieldAgents = agents.filter((a) => a.role === 'agent');

  // Elenco ordinato delle province presenti nei clienti
  const availableProvinces = useMemo(() => {
    const set = new Set();
    clients.forEach((c) => {
      if (c.province && c.province.trim()) {
        set.add(c.province.trim().toUpperCase());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'it'));
  }, [clients]);

  const finalizeConfigsForSave = (configsMap) => {
    const activeCompanyIds = Object.keys(configsMap).filter((id) => configsMap[id]?.enabled);
    const finalizedConfigs = {};
    activeCompanyIds.forEach((cId) => {
      const cfg = configsMap[cId] || { enabled: true, quantity: 1 };
      const compObj = companies.find((c) => c.id === cId);
      const supports = getCompanySupports(compObj);
      const custom = {};
      const sourceMap = cfg.customMaterials || cfg.fixedSupports || {};

      supports.forEach((s) => {
        if (sourceMap[s] !== undefined) {
          custom[s] = Math.max(0, parseInt(sourceMap[s], 10) || 0);
        } else {
          custom[s] = cfg.quantity !== undefined ? Math.max(0, Number(cfg.quantity) || 0) : 1;
        }
      });

      const customSupportsMap = {};
      supports.forEach((s) => {
        if (cfg.customSupports && cfg.customSupports[s] !== undefined) {
          customSupportsMap[s] = Boolean(cfg.customSupports[s]);
        } else {
          customSupportsMap[s] = Boolean(cfg.customPricing);
        }
      });
      const anyCustomSupport =
        supports.length > 0
          ? Object.values(customSupportsMap).some(Boolean)
          : Boolean(cfg.customPricing);

      const maxQty = Math.max(1, ...Object.values(custom).map((q) => Number(q) || 0));
      finalizedConfigs[cId] = {
        enabled: true,
        quantity: maxQty,
        customPricing: anyCustomSupport,
        customSupports: customSupportsMap,
        customMaterials: custom,
        fixedSupports: custom,
        supportDetails: cfg.supportDetails && typeof cfg.supportDetails === 'object' ? cfg.supportDetails : {}
      };
    });
    return { activeCompanyIds, finalizedConfigs };
  };

  const handleSaveClient = (e) => {
    e.preventDefault();
    if (!name.trim() || !province.trim() || !agentId) return;
    const { activeCompanyIds, finalizedConfigs } = finalizeConfigsForSave(companyConfigs);

    setClients((prev) => [
      ...prev,
      {
        id: 'cl_' + Date.now(),
        name: name.trim(),
        province: province.trim().toUpperCase(),
        agentId,
        tags: clientTags,
        companyIds: activeCompanyIds,
        companyConfigs: finalizedConfigs
      }
    ]);

    setName('');
    setProvince('');
    setAgentId('');
    setClientTags([]);
    setCompanyConfigs({});
  };

  const handleSaveEditedClient = (e) => {
    e.preventDefault();
    if (!editingClientId || !editName.trim() || !editProvince.trim() || !editAgentId) return;
    const { activeCompanyIds, finalizedConfigs } = finalizeConfigsForSave(editCompanyConfigs);

    setClients((prev) =>
      prev.map((c) =>
        c.id === editingClientId
          ? {
              ...c,
              name: editName.trim(),
              province: editProvince.trim().toUpperCase(),
              agentId: editAgentId,
              tags: editTags,
              customPricing: false,
              companyIds: activeCompanyIds,
              companyConfigs: finalizedConfigs
            }
          : c
      )
    );
    setEditingClientId(null);
  };

  const handleEditClient = (cl) => {
    setEditingClientId(cl.id);
    setEditName(cl.name);
    setEditProvince(cl.province || '');
    setEditAgentId(cl.agentId || '');
    setEditTags(Array.isArray(cl.tags) ? [...cl.tags] : []);
    const restored = {};
    (cl.companyIds || []).forEach((id) => {
      const existingCfg = cl.companyConfigs?.[id];
      const compObj = companies.find((co) => co.id === id);
      const supports = getCompanySupports(compObj);
      const existingCustom = existingCfg?.customMaterials || existingCfg?.fixedSupports;
      const custom = {};

      supports.forEach((s) => {
        if (existingCustom && existingCustom[s] !== undefined) {
          custom[s] = Math.max(0, parseInt(existingCustom[s], 10) || 0);
        } else {
          custom[s] = existingCfg?.quantity ? Math.max(0, Number(existingCfg.quantity)) : 1;
        }
      });

      const customSupportsMap = {};
      const legacyCustomPricing = isCompanyCustomPricingForClient(cl, id);
      supports.forEach((s) => {
        if (existingCfg?.customSupports && existingCfg.customSupports[s] !== undefined) {
          customSupportsMap[s] = Boolean(existingCfg.customSupports[s]);
        } else {
          customSupportsMap[s] = legacyCustomPricing;
        }
      });
      const anyCustomSupport =
        supports.length > 0
          ? Object.values(customSupportsMap).some(Boolean)
          : legacyCustomPricing;

      const maxQty = Math.max(1, ...Object.values(custom).map((q) => Number(q) || 0));
      restored[id] = {
        enabled: true,
        quantity: maxQty,
        customPricing: anyCustomSupport,
        customSupports: customSupportsMap,
        customMaterials: custom,
        fixedSupports: custom,
        supportDetails: existingCfg?.supportDetails ? { ...existingCfg.supportDetails } : {}
      };
    });
    setEditCompanyConfigs(restored);
  };

  const handleSupportQtyChange = (setter, compId, supportName, val) => {
    setter((prevConfigs) => {
      const curr = prevConfigs[compId] || { enabled: true, quantity: 1 };
      const compObj = companies.find((c) => c.id === compId);
      const allSupports = getCompanySupports(compObj);
      const prevCustom = curr.customMaterials || curr.fixedSupports || {};
      const parsed = Math.max(0, parseInt(val, 10) || 0);
      const prevQty = prevCustom[supportName] !== undefined ? Number(prevCustom[supportName]) : 1;

      const updatedCustom = { ...prevCustom, [supportName]: parsed };
      allSupports.forEach((s) => {
        if (updatedCustom[s] === undefined) {
          updatedCustom[s] = curr.quantity !== undefined ? Math.max(0, Number(curr.quantity) || 0) : 1;
        }
      });

      const nextSupportDetails = { ...(curr.supportDetails || {}) };
      if (prevQty <= 0 && parsed >= 1) {
        // Riattivando un supporto da 0 a >=1, tutte le finiture ripartono selezionate
        delete nextSupportDetails[supportName];
      }

      const maxQty = Math.max(1, ...Object.values(updatedCustom).map((q) => Number(q) || 0));
      return {
        ...prevConfigs,
        [compId]: {
          ...curr,
          enabled: true,
          quantity: maxQty,
          customMaterials: updatedCustom,
          fixedSupports: updatedCustom,
          supportDetails: nextSupportDetails
        }
      };
    });
  };

  const handleSetAllSupportsQty = (setter, compId, targetQty) => {
    const compObj = companies.find((c) => c.id === compId);
    const allSupports = getCompanySupports(compObj);
    const updatedCustom = {};
    allSupports.forEach((s) => {
      updatedCustom[s] = targetQty;
    });
    setter((prevConfigs) => ({
      ...prevConfigs,
      [compId]: {
        ...(prevConfigs[compId] || {}),
        enabled: true,
        quantity: Math.max(1, targetQty),
        customMaterials: updatedCustom,
        fixedSupports: updatedCustom,
        supportDetails: targetQty >= 1 ? {} : prevConfigs[compId]?.supportDetails || {}
      }
    }));
  };

  const handleIncrementAllSupportsQty = (setter, compId) => {
    const compObj = companies.find((c) => c.id === compId);
    const allSupports = getCompanySupports(compObj);

    setter((prevConfigs) => {
      const curr = prevConfigs[compId] || { enabled: true, quantity: 1 };
      const prevCustom = curr.customMaterials || curr.fixedSupports || {};
      const updatedCustom = {};
      const nextSupportDetails = { ...(curr.supportDetails || {}) };

      allSupports.forEach((s) => {
        const prevVal =
          prevCustom[s] !== undefined
            ? Math.max(0, Number(prevCustom[s]) || 0)
            : curr.quantity !== undefined
            ? Math.max(0, Number(curr.quantity) || 0)
            : 1;
        const nextVal = prevVal + 1;
        updatedCustom[s] = nextVal;

        const cats = getSupportCategories(compObj, s);
        if (cats.length > 0 && nextSupportDetails[s]) {
          const prevMap = nextSupportDetails[s];
          const updatedMap = { ...prevMap };
          cats.forEach((cat) => {
            (cat.finishes || []).forEach((f) => {
              const curFinVal = prevMap[f.id];
              if (curFinVal === undefined) {
                updatedMap[f.id] = nextVal;
              } else if (typeof curFinVal === 'boolean') {
                updatedMap[f.id] = curFinVal ? nextVal : 0;
              } else {
                const n = Number(curFinVal) || 0;
                updatedMap[f.id] = n > 0 ? nextVal : 0;
              }
            });
          });
          nextSupportDetails[s] = updatedMap;
        }
      });

      const maxQty = Math.max(1, ...Object.values(updatedCustom).map((q) => Number(q) || 0));
      return {
        ...prevConfigs,
        [compId]: {
          ...curr,
          enabled: true,
          quantity: maxQty,
          customMaterials: updatedCustom,
          fixedSupports: updatedCustom,
          supportDetails: nextSupportDetails
        }
      };
    });
  };

  const updateSupportFinishesMap = (setter, compId, supportName, updaterFn) => {
    const compObj = companies.find((c) => c.id === compId);
    const categories = getSupportCategories(compObj, supportName);

    setter((prevConfigs) => {
      const curr = prevConfigs[compId] || { enabled: true, quantity: 1 };
      const prevCustom = curr.customMaterials || curr.fixedSupports || {};
      const currentSupportQty =
        prevCustom[supportName] !== undefined
          ? Number(prevCustom[supportName])
          : curr.quantity !== undefined
          ? Number(curr.quantity)
          : 1;

      const currentFinMap = {};
      categories.forEach((cat) => {
        (cat.finishes || []).forEach((f) => {
          currentFinMap[f.id] = getSupportFinishQty(curr, supportName, currentSupportQty, f.id);
        });
      });

      const targetMax = Math.max(1, currentSupportQty);
      const nextFinMap = updaterFn(currentFinMap, categories, targetMax);
      const anySelected = Object.values(nextFinMap).some((v) => Number(v) > 0 || v === true);
      const nextSupportQty = anySelected ? targetMax : 0;
      const updatedCustom = { ...prevCustom, [supportName]: nextSupportQty };
      const maxQty = Math.max(1, ...Object.values(updatedCustom).map((q) => Number(q) || 0));

      return {
        ...prevConfigs,
        [compId]: {
          ...curr,
          enabled: true,
          quantity: maxQty,
          customMaterials: updatedCustom,
          fixedSupports: updatedCustom,
          supportDetails: {
            ...(curr.supportDetails || {}),
            [supportName]: nextFinMap
          }
        }
      };
    });
  };

  const handleToggleSampleCategory = (setter, compId, supportName, category) => {
    const finishes = Array.isArray(category.finishes) ? category.finishes : [];
    if (finishes.length === 0) return;
    updateSupportFinishesMap(setter, compId, supportName, (currMap, _cats, targetMax) => {
      const allSelected = finishes.every((f) => Number(currMap[f.id]) > 0);
      const nextVal = allSelected ? 0 : targetMax;
      const next = { ...currMap };
      finishes.forEach((f) => {
        next[f.id] = nextVal;
      });
      return next;
    });
  };

  const handleToggleSampleFinish = (setter, compId, supportName, finId) => {
    updateSupportFinishesMap(setter, compId, supportName, (currMap, _cats, targetMax) => ({
      ...currMap,
      [finId]: Number(currMap[finId]) > 0 ? 0 : targetMax
    }));
  };

  const handleSetSampleFinishQty = (setter, compId, supportName, finId, newQty) => {
    updateSupportFinishesMap(setter, compId, supportName, (currMap, _cats, targetMax) => ({
      ...currMap,
      [finId]: Math.max(0, Math.min(targetMax, Number(newQty) || 0))
    }));
  };

  const handleSetAllSamplesInSupport = (setter, compId, supportName, value) => {
    updateSupportFinishesMap(setter, compId, supportName, (currMap, categories, targetMax) => {
      const next = { ...currMap };
      const targetVal = value ? targetMax : 0;
      categories.forEach((cat) => {
        (cat.finishes || []).forEach((f) => {
          next[f.id] = targetVal;
        });
      });
      return next;
    });
  };

  const renderCompanyConfigsGrid = (configsMap, setter, targetMode) => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {companies.map((comp) => {
        const cfg = configsMap[comp.id] || { enabled: false, quantity: 1, customMaterials: null };
        const companySupports = getCompanySupports(comp);

        return (
          <div
            key={comp.id}
            className={`p-3.5 rounded-xl border text-xs space-y-3 transition-all ${
              cfg.enabled ? 'bg-indigo-50/40 border-indigo-200' : 'bg-slate-50/40 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center space-x-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.enabled}
                  onChange={() => {
                    const nextEnabled = !cfg.enabled;
                    if (nextEnabled) {
                      const initialCustom = {};
                      companySupports.forEach((s) => {
                        initialCustom[s] = 1;
                      });
                      setter((prevConfigs) => ({
                        ...prevConfigs,
                        [comp.id]: {
                          enabled: true,
                          quantity: 1,
                          customPricing: Boolean(cfg.customPricing),
                          customMaterials: cfg.customMaterials || initialCustom,
                          fixedSupports: cfg.fixedSupports || initialCustom,
                          supportDetails: cfg.supportDetails || {}
                        }
                      }));
                    } else {
                      setter((prevConfigs) => ({
                        ...prevConfigs,
                        [comp.id]: { ...cfg, enabled: false }
                      }));
                    }
                  }}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-sm">{comp.name}</span>
                {comp.code && (
                  <span className="text-[10px] bg-slate-200/80 text-slate-600 px-1.5 py-0.5 rounded font-semibold uppercase">
                    {comp.code}
                  </span>
                )}
              </label>

              {cfg.enabled && (
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleIncrementAllSupportsQty(setter, comp.id)}
                    className="text-[10px] bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-0.5 rounded font-bold transition-colors"
                    title="Incrementa di +1 tutti i supporti e le finiture attive di questa azienda"
                  >
                    +1 Kit a tutti
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => handleSetAllSupportsQty(setter, comp.id, 1)}
                    className="text-[10px] text-indigo-600 hover:underline font-semibold"
                    title="Imposta tutti i supporti a 1"
                  >
                    Tutti a 1
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => handleSetAllSupportsQty(setter, comp.id, 0)}
                    className="text-[10px] text-slate-400 hover:text-rose-500 underline font-semibold"
                    title="Azzera quantità supporti"
                  >
                    Azzera
                  </button>
                </div>
              )}
            </div>

            {cfg.enabled && (
              <div className="space-y-2 pt-1.5 border-t border-indigo-100">
                {/* Toggle rapido per tutti i supporti dell'azienda: Pers. (no scarico magazzino) */}
                <label
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                    cfg.customPricing
                      ? 'bg-purple-600 text-white border-purple-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-purple-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.customPricing)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const nextCustomSupports = {};
                        companySupports.forEach((s) => {
                          nextCustomSupports[s] = checked;
                        });
                        setter((prevConfigs) => ({
                          ...prevConfigs,
                          [comp.id]: {
                            ...(prevConfigs[comp.id] || cfg),
                            enabled: true,
                            customPricing: checked,
                            customSupports: nextCustomSupports
                          }
                        }));
                      }}
                      className="rounded text-purple-600 focus:ring-purple-500"
                    />
                    <span className="truncate">Pers. su tutti i supporti (no scarico magazzino)</span>
                  </div>
                  {cfg.customPricing && (
                    <span className="text-[9px] bg-white/20 px-1.5 py-0.5 rounded uppercase flex-shrink-0">
                      Attivo
                    </span>
                  )}
                </label>

                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700">
                    Supporti fissi in showroom del cliente:
                  </span>
                  <span className="text-[10px] text-slate-400">
                    (0 = non presente)
                  </span>
                </div>

                {/* Mostra ESCLUSIVAMENTE i supporti fissi configurati sull'azienda */}
                <div className="space-y-1.5">
                  {companySupports.map((supportName) => {
                    const currentVal =
                      cfg.customMaterials && cfg.customMaterials[supportName] !== undefined
                        ? cfg.customMaterials[supportName]
                        : cfg.fixedSupports && cfg.fixedSupports[supportName] !== undefined
                        ? cfg.fixedSupports[supportName]
                        : cfg.quantity !== undefined
                        ? cfg.quantity
                        : 1;

                    const { active: activeSamples, total: totalSamples } = getSupportSamplesCounts(
                      cfg,
                      comp,
                      supportName,
                      currentVal
                    );

                    const isSupportPers =
                      cfg.customSupports && cfg.customSupports[supportName] !== undefined
                        ? Boolean(cfg.customSupports[supportName])
                        : Boolean(cfg.customPricing);

                    return (
                      <div
                        key={supportName}
                        className={`p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 shadow-2xs transition-colors ${
                          currentVal > 0
                            ? 'bg-white border-slate-200 text-slate-800'
                            : 'bg-slate-100/70 border-slate-200 text-slate-400'
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex items-center flex-wrap gap-1.5">
                          <span
                            className={`font-semibold text-xs truncate ${
                              currentVal > 0 ? 'text-slate-800' : 'text-slate-400 line-through'
                            }`}
                            title={supportName}
                          >
                            {supportName}
                          </span>

                          <label
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer select-none transition-colors ${
                              isSupportPers
                                ? 'bg-purple-100 text-purple-800 border-purple-300'
                                : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-purple-50 hover:text-purple-700'
                            }`}
                            title="Personalizzato (no scarico magazzino per questo supporto)"
                          >
                            <input
                              type="checkbox"
                              checked={isSupportPers}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setter((prevConfigs) => {
                                  const curr = prevConfigs[comp.id] || cfg;
                                  const nextCustomSupports = { ...(curr.customSupports || {}) };
                                  companySupports.forEach((s) => {
                                    if (nextCustomSupports[s] === undefined) {
                                      nextCustomSupports[s] = Boolean(curr.customPricing);
                                    }
                                  });
                                  nextCustomSupports[supportName] = checked;
                                  const anyPers = Object.values(nextCustomSupports).some(Boolean);
                                  return {
                                    ...prevConfigs,
                                    [comp.id]: {
                                      ...curr,
                                      enabled: true,
                                      customSupports: nextCustomSupports,
                                      customPricing: anyPers
                                    }
                                  };
                                });
                              }}
                              className="w-3 h-3 rounded text-purple-600 focus:ring-purple-500"
                            />
                            <span>Pers.</span>
                          </label>

                          {totalSamples > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedSampleCats({});
                                setSamplesModal({
                                  target: targetMode,
                                  compId: comp.id,
                                  supportName
                                });
                              }}
                              className={`text-[10px] px-2 py-0.5 rounded-md border font-bold inline-flex items-center gap-1 transition-colors ${
                                activeSamples === totalSamples
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : activeSamples > 0
                                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                              }`}
                              title="Seleziona categorie e finiture presenti in showroom"
                            >
                              <FolderOpen className="w-3 h-3" />
                              <span>Dettaglio campioni ({activeSamples}/{totalSamples})</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center space-x-1 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleSupportQtyChange(
                                setter,
                                comp.id,
                                supportName,
                                Math.max(0, Number(currentVal || 0) - 1)
                              )
                            }
                            className="w-6 h-6 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded text-xs"
                            title="Diminuisci quantità"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={currentVal}
                            onChange={(e) =>
                              handleSupportQtyChange(setter, comp.id, supportName, e.target.value)
                            }
                            className="w-12 p-1 border border-slate-300 rounded text-center font-bold text-xs bg-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleSupportQtyChange(
                                setter,
                                comp.id,
                                supportName,
                                Number(currentVal || 0) + 1
                              )
                            }
                            className="w-6 h-6 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded text-xs"
                            title="Aumenta quantità"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const handleSyncAllClientsEquipment = () => {
    if (clients.length === 0) return;
    const confirmed = window.confirm(
      `Vuoi sincronizzare i supporti fissi e le nuove finiture delle aziende su tutti i ${clients.length} clienti esistenti?\n\nI nuovi supporti/finiture verranno aggiunti a 1, preservando tutte le quantità ed esclusioni (0) già personalizzate.`
    );
    if (!confirmed) return;

    let updatedClientsCount = 0;
    const nextClients = clients.map((cl) => {
      const compIds = Array.isArray(cl.companyIds) ? cl.companyIds : [];
      if (compIds.length === 0) return cl;

      const nextCompanyConfigs = { ...(cl.companyConfigs || {}) };
      let clientChanged = false;

      compIds.forEach((compId) => {
        const compObj = companies.find((c) => c.id === compId);
        if (!compObj) return;
        const supports = getCompanySupports(compObj);
        const existingCfg = nextCompanyConfigs[compId] || { enabled: true, quantity: 1 };
        const existingCustom = existingCfg.customMaterials || existingCfg.fixedSupports || {};
        const nextCustom = { ...existingCustom };
        let compChanged = false;

        supports.forEach((supportName) => {
          if (nextCustom[supportName] === undefined) {
            nextCustom[supportName] = 1;
            compChanged = true;
          }
        });

        const nextDetails =
          existingCfg.supportDetails && typeof existingCfg.supportDetails === 'object'
            ? { ...existingCfg.supportDetails }
            : {};

        supports.forEach((supportName) => {
          const sQty = Number(nextCustom[supportName]);
          const cats = getSupportCategories(compObj, supportName);
          if (cats.length > 0 && nextDetails[supportName] && sQty > 0) {
            const finMap = { ...nextDetails[supportName] };
            let finChanged = false;
            cats.forEach((cat) => {
              (cat.finishes || []).forEach((fin) => {
                if (finMap[fin.id] === undefined) {
                  finMap[fin.id] = 1;
                  finChanged = true;
                }
              });
            });
            if (finChanged) {
              nextDetails[supportName] = finMap;
              compChanged = true;
            }
          }
        });

        if (compChanged || !existingCfg.customMaterials || !existingCfg.fixedSupports) {
          const maxQty = Math.max(1, ...Object.values(nextCustom).map((q) => Number(q) || 0));
          nextCompanyConfigs[compId] = {
            ...existingCfg,
            enabled: true,
            quantity: maxQty,
            customMaterials: nextCustom,
            fixedSupports: nextCustom,
            supportDetails: nextDetails
          };
          clientChanged = true;
        }
      });

      if (clientChanged) {
        updatedClientsCount += 1;
        return {
          ...cl,
          companyConfigs: nextCompanyConfigs
        };
      }
      return cl;
    });

    setClients(nextClients);
    setSyncNotice(
      `Dotazioni sincronizzate su ${clients.length} clienti (${updatedClientsCount} aggiornati)`
    );
    setTimeout(() => setSyncNotice(''), 5000);
  };

  const filteredClients = clients
    .filter((c) => {
      const matchName =
        !searchFilter.trim() ||
        (c.name || '').toLowerCase().includes(searchFilter.trim().toLowerCase());
      const matchProvince =
        !provinceFilter ||
        (c.province || '').trim().toUpperCase() === provinceFilter;
      const matchAgent =
        !agentFilter || c.agentId === agentFilter;
      const matchCompany =
        !companyFilter ||
        (Array.isArray(c.companyIds) && c.companyIds.includes(companyFilter));
      const matchTag =
        !tagFilter ||
        (Array.isArray(c.tags) && c.tags.includes(tagFilter));
      const matchCustomPricing =
        !customPricingFilter || hasAnyCustomPricing(c);

      return matchName && matchProvince && matchAgent && matchCompany && matchTag && matchCustomPricing;
    })
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it', { sensitivity: 'base' }));

  const hasActiveFilters = Boolean(
    searchFilter.trim() || provinceFilter || agentFilter || companyFilter || tagFilter || customPricingFilter
  );

  const resetFilters = () => {
    setSearchFilter('');
    setProvinceFilter('');
    setAgentFilter('');
    setCompanyFilter('');
    setTagFilter('');
    setCustomPricingFilter(false);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveClient} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">Nuovo Cliente</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Ragione Sociale"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Provincia (es. TV)"
            value={province}
            onChange={(e) => setProvince(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <select
            required
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">-- Assegna ad Agente --</option>
            {fieldAgents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 mr-1">Simboli / Importanza:</span>
          {CLIENT_IMPORTANCE_TAGS.map((tag) => {
            const isActive = clientTags.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() =>
                  setClientTags((prev) =>
                    isActive ? prev.filter((id) => id !== tag.id) : [...prev, tag.id]
                  )
                }
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                  isActive
                    ? tag.activeClass
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tag.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-500 uppercase">
            Aziende Trattate & Supporti Fissi in Dotazione al Cliente:
          </div>
          {renderCompanyConfigsGrid(companyConfigs, setCompanyConfigs, 'new')}
        </div>

        <button type="submit" className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors">
          + Salva Cliente
        </button>
      </form>

      {editingClientId && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingClientId(null)}
        >
          <form
            onSubmit={handleSaveEditedClient}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
              <h3 className="font-bold text-sm text-slate-900">
                Modifica Cliente e Dotazione Supporti Fissi
              </h3>
              <button
                type="button"
                onClick={() => setEditingClientId(null)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold transition-colors"
                title="Chiudi"
                aria-label="Chiudi"
              >
                ×
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Ragione Sociale"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="p-2.5 text-xs border border-slate-200 rounded-xl"
                />
                <input
                  type="text"
                  required
                  placeholder="Provincia (es. TV)"
                  value={editProvince}
                  onChange={(e) => setEditProvince(e.target.value)}
                  className="p-2.5 text-xs border border-slate-200 rounded-xl"
                />
                <select
                  required
                  value={editAgentId}
                  onChange={(e) => setEditAgentId(e.target.value)}
                  className="p-2.5 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">-- Assegna ad Agente --</option>
                  {fieldAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-slate-600 mr-1">
                  Simboli / Importanza Cliente:
                </span>
                {CLIENT_IMPORTANCE_TAGS.map((tag) => {
                  const isActive = editTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() =>
                        setEditTags((prev) =>
                          isActive ? prev.filter((id) => id !== tag.id) : [...prev, tag.id]
                        )
                      }
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                        isActive
                          ? tag.activeClass
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-500 uppercase">
                  Aziende Trattate & Supporti Fissi in Dotazione al Cliente:
                </div>
                {renderCompanyConfigsGrid(editCompanyConfigs, setEditCompanyConfigs, 'edit')}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingClientId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition-colors"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
              >
                Salva Modifiche Cliente
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-bold text-sm">
                Clienti ({filteredClients.length}{hasActiveFilters ? ` su ${clients.length}` : ''})
              </span>
              <button
                type="button"
                onClick={handleSyncAllClientsEquipment}
                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                title="Aggiunge i nuovi supporti fissi e finiture delle aziende sui clienti esistenti senza sovrascrivere le personalizzazioni"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sincronizza Dotazioni Aziende</span>
              </button>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-rose-600 font-bold hover:underline"
              >
                Azzera filtri
              </button>
            )}
          </div>

          {syncNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{syncNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncNotice('')}
                className="text-emerald-700 hover:text-emerald-900 font-bold"
              >
                ×
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              placeholder="Cerca per cliente..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
            />
            <select
              value={provinceFilter}
              onChange={(e) => setProvinceFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
            >
              <option value="">Tutte le province</option>
              {availableProvinces.map((prov) => (
                <option key={prov} value={prov}>
                  Provincia: {prov}
                </option>
              ))}
            </select>
            <select
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
            >
              <option value="">Tutti gli agenti</option>
              {fieldAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  Agente: {a.name}
                </option>
              ))}
            </select>
            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
            >
              <option value="">Tutte le aziende</option>
              {companies.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  Azienda: {comp.name}
                </option>
              ))}
            </select>
          </div>

          {/* Barra scorciatoie simboli / importanza */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setTagFilter('');
                setCustomPricingFilter(false);
              }}
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                !tagFilter && !customPricingFilter
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Tutti ({clients.length})
            </button>
            {CLIENT_IMPORTANCE_TAGS.map((tag) => {
              const count = clients.filter(
                (c) => Array.isArray(c.tags) && c.tags.includes(tag.id)
              ).length;
              const isActive = tagFilter === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => setTagFilter(isActive ? '' : tag.id)}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    isActive
                      ? tag.activeClass
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tag.filterLabel || tag.label} ({count})
                </button>
              );
            })}
            {(() => {
              const customCount = clients.filter((c) => hasAnyCustomPricing(c)).length;
              return (
                <button
                  type="button"
                  onClick={() => setCustomPricingFilter((prev) => !prev)}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    customPricingFilter
                      ? 'bg-purple-600 text-white border-purple-700'
                      : 'bg-white text-purple-700 border-purple-200 hover:bg-purple-50'
                  }`}
                >
                  Personalizzati ({customCount})
                </button>
              );
            })()}
          </div>
        </div>

        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase">
            <tr>
              <th className="p-3">Cliente</th>
              <th className="p-3">Prov</th>
              <th className="p-3">Agente</th>
              <th className="p-3">Aziende & Dotazione Supporti Fissi</th>
              <th className="p-3 text-right">Azioni</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredClients.length === 0 ? (
              <tr>
                <td colSpan="5" className="p-6 text-center text-slate-400">
                  Nessun cliente corrisponde ai filtri selezionati.
                </td>
              </tr>
            ) : (
              filteredClients.map((c) => {
                const ag = agents.find((a) => a.id === c.agentId);
                return (
                  <tr key={c.id}>
                    <td className="p-3 font-bold">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{c.name}</span>
                        {Array.isArray(c.tags) &&
                          c.tags.map((tId) => {
                            const tagDef = CLIENT_IMPORTANCE_TAGS.find(
                              (t) => t.id === tId || t.label === tId
                            );
                            if (!tagDef) return null;
                            return (
                              <span
                                key={tagDef.id}
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${tagDef.badgeClass}`}
                              >
                                {tagDef.label}
                              </span>
                            );
                          })}
                      </div>
                    </td>
                    <td className="p-3">{c.province}</td>
                    <td className="p-3 text-indigo-600 font-medium">{ag ? ag.name : '-'}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(c.companyIds || []).map((id) => {
                          const comp = companies.find((co) => co.id === id);
                          if (!comp) return null;
                          const cfg = c.companyConfigs?.[id] || {};
                          const custom = cfg.customMaterials || cfg.fixedSupports;
                          const baseQty = cfg.quantity ? Math.max(1, Number(cfg.quantity) || 1) : 1;
                          const isCustom = isCompanyCustomPricingForClient(c, id);
                          const customSuffix = isCustom ? ' · Pers.' : '';

                          let compactLabel = `${comp.name}: ${baseQty} kit${customSuffix}`;
                          let tooltipText = `${comp.name}: ${baseQty} kit${
                            isCustom ? ' (Listini Personalizzati - no scarico magazzino)' : ''
                          } — Clicca per vedere l'esploso completo`;
                          let isZero = false;

                          if (custom && typeof custom === 'object') {
                            const activeEntries = Object.entries(custom).filter(([, q]) => Number(q) > 0);
                            if (activeEntries.length > 0) {
                              tooltipText = `${comp.name}: ${activeEntries
                                .map(([sName, q]) => `${q}x ${sName}`)
                                .join(', ')}${
                                isCustom ? ' [Listini Personalizzati - no scarico magazzino]' : ''
                              } — Clicca per vedere l'esploso completo`;
                            } else {
                              compactLabel = `${comp.name}: 0 kit${customSuffix}`;
                              tooltipText = `${comp.name}: Nessun supporto attivo${
                                isCustom ? ' [Listini Personalizzati]' : ''
                              } — Clicca per vedere l'esploso completo`;
                              isZero = true;
                            }
                          }

                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setViewingClientId(c.id)}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                                isZero
                                  ? 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                                  : isCustom
                                  ? 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100 hover:border-purple-300'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-100 hover:bg-indigo-100 hover:border-indigo-300'
                              }`}
                              title={tooltipText}
                            >
                              {compactLabel}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingClientId(c.id)}
                        className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg inline-flex items-center"
                        title="Vedi Dotazione"
                        aria-label="Vedi Dotazione"
                      >
                        <svg
                          className="w-4 h-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditClient(c)}
                        className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg"
                        title="Modifica cliente e supporti fissi"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setClients((prev) => prev.filter((cl) => cl.id !== c.id));
                          setDeliveries((prev) => prev.filter((d) => d.clientId !== c.id));
                        }}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        title="Elimina cliente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Sotto-modale Dettaglio Campioni per Categoria e Finitura */}
      {samplesModal && (() => {
        const isEditTarget = samplesModal.target === 'edit';
        const targetConfigsMap = isEditTarget ? editCompanyConfigs : companyConfigs;
        const targetSetter = isEditTarget ? setEditCompanyConfigs : setCompanyConfigs;
        const comp = companies.find((co) => co.id === samplesModal.compId);
        const cfg = targetConfigsMap[samplesModal.compId] || {};
        const prevCustom = cfg.customMaterials || cfg.fixedSupports || {};
        const currentQty =
          prevCustom[samplesModal.supportName] !== undefined
            ? Number(prevCustom[samplesModal.supportName])
            : cfg.quantity !== undefined
            ? Number(cfg.quantity)
            : 1;

        const { active: activeCount, total: totalCount, categories } = getSupportSamplesCounts(
          cfg,
          comp,
          samplesModal.supportName,
          currentQty
        );

        return (
          <div
            className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSamplesModal(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                    <h3 className="font-bold text-sm text-slate-900 truncate">
                      Dettaglio campioni: {samplesModal.supportName}
                    </h3>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {comp?.name || 'Azienda'} • {activeCount} su {totalCount} finiture presenti in showroom
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSamplesModal(null)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold transition-colors"
                  title="Chiudi"
                  aria-label="Chiudi"
                >
                  ×
                </button>
              </div>

              <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleSetAllSamplesInSupport(
                        targetSetter,
                        samplesModal.compId,
                        samplesModal.supportName,
                        true
                      )
                    }
                    className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-lg text-[11px] font-bold transition-colors"
                  >
                    {currentQty > 1 ? `Tutti al max (${currentQty})` : 'Seleziona tutte'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSetAllSamplesInSupport(
                        targetSetter,
                        samplesModal.compId,
                        samplesModal.supportName,
                        false
                      )
                    }
                    className="px-2.5 py-1 bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 rounded-lg text-[11px] font-semibold transition-colors"
                  >
                    {currentQty > 1 ? 'Azzera tutti (0)' : 'Deseleziona tutte'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const anyOpen = categories.some((cat) => expandedSampleCats[cat.id]);
                    if (anyOpen) {
                      setExpandedSampleCats({});
                    } else {
                      const allOpen = {};
                      categories.forEach((cat) => {
                        allOpen[cat.id] = true;
                      });
                      setExpandedSampleCats(allOpen);
                    }
                  }}
                  className="text-[11px] text-indigo-600 hover:underline font-semibold"
                >
                  {categories.some((cat) => expandedSampleCats[cat.id])
                    ? 'Comprimi tutte'
                    : 'Espandi tutte'}
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-2.5 flex-1 bg-slate-50/40">
                {categories.map((cat) => {
                  const finishes = Array.isArray(cat.finishes) ? cat.finishes : [];
                  const catActiveCount = finishes.filter((f) =>
                    getSupportFinishState(cfg, samplesModal.supportName, currentQty, f.id)
                  ).length;
                  const allCatSelected = finishes.length > 0 && catActiveCount === finishes.length;
                  const someCatSelected = catActiveCount > 0 && catActiveCount < finishes.length;
                  const isCatExpanded = Boolean(expandedSampleCats[cat.id]);

                  return (
                    <div
                      key={cat.id}
                      className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-slate-50/60">
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={allCatSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someCatSelected;
                            }}
                            onChange={() =>
                              handleToggleSampleCategory(
                                targetSetter,
                                samplesModal.compId,
                                samplesModal.supportName,
                                cat
                              )
                            }
                            className="rounded text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="font-bold text-xs text-slate-800 truncate">
                            {cat.name}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                              allCatSelected
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : someCatSelected
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {catActiveCount}/{finishes.length}
                          </span>
                        </label>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSampleCats((prev) => ({
                              ...prev,
                              [cat.id]: !prev[cat.id]
                            }))
                          }
                          className="px-2 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 rounded-lg inline-flex items-center gap-1"
                        >
                          <span>{isCatExpanded ? 'Nascondi' : 'Finiture'}</span>
                          {isCatExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {isCatExpanded && (
                        <div className="px-3.5 pb-3 pt-2 border-t border-slate-100 bg-slate-50/50">
                          {finishes.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">
                              Nessuna finitura in questa categoria.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {finishes.map((fin) => {
                                const finQty = getSupportFinishQty(
                                  cfg,
                                  samplesModal.supportName,
                                  currentQty,
                                  fin.id
                                );
                                const isChecked = finQty > 0;

                                if (currentQty > 1) {
                                  return (
                                    <div
                                      key={fin.id}
                                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                                        isChecked
                                          ? 'bg-white border-emerald-200 text-slate-800'
                                          : 'bg-slate-100/70 border-slate-200 text-slate-400'
                                      }`}
                                    >
                                      <span className={`truncate ${!isChecked ? 'line-through' : ''}`}>
                                        {fin.name}
                                      </span>
                                      <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden flex-shrink-0 bg-white">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleSetSampleFinishQty(
                                              targetSetter,
                                              samplesModal.compId,
                                              samplesModal.supportName,
                                              fin.id,
                                              finQty - 1
                                            )
                                          }
                                          className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                                          title="Diminuisci quantità"
                                        >
                                          -
                                        </button>
                                        <span className="px-2 font-black text-slate-900 min-w-[24px] text-center">
                                          {finQty}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleSetSampleFinishQty(
                                              targetSetter,
                                              samplesModal.compId,
                                              samplesModal.supportName,
                                              fin.id,
                                              finQty + 1
                                            )
                                          }
                                          className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                                          title="Aumenta quantità"
                                        >
                                          +
                                        </button>
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <label
                                    key={fin.id}
                                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                      isChecked
                                        ? 'bg-white border-emerald-200 text-slate-800'
                                        : 'bg-slate-100/70 border-slate-200 text-slate-400'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() =>
                                        handleToggleSampleFinish(
                                          targetSetter,
                                          samplesModal.compId,
                                          samplesModal.supportName,
                                          fin.id
                                        )
                                      }
                                      className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className={`truncate ${!isChecked ? 'line-through' : ''}`}>
                                      {fin.name}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setSamplesModal(null)}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
                >
                  Conferma Selezione
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Scheda riepilogativa in sola lettura "Vedi Dotazione" */}
      {viewingClientId && (() => {
        const viewClient = clients.find((cl) => cl.id === viewingClientId);
        if (!viewClient) return null;
        const viewAgent = agents.find((a) => a.id === viewClient.agentId);
        const clientCompanyIds = Array.isArray(viewClient.companyIds) ? viewClient.companyIds : [];

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setViewingClientId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 truncate">
                    Dotazione Showroom: {viewClient.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Provincia: <strong className="text-slate-700">{viewClient.province || '-'}</strong> • Agente:{' '}
                    <strong className="text-indigo-600">{viewAgent ? viewAgent.name : '-'}</strong> •{' '}
                    {clientCompanyIds.length}{' '}
                    {clientCompanyIds.length === 1 ? 'azienda trattata' : 'aziende trattate'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingClientId(null)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold transition-colors"
                  title="Chiudi"
                  aria-label="Chiudi"
                >
                  ×
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50/50">
                {clientCompanyIds.length === 0 ? (
                  <div className="bg-white p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                    Nessuna azienda associata a questo cliente.
                  </div>
                ) : (
                  clientCompanyIds.map((compId) => {
                    const comp = companies.find((co) => co.id === compId);
                    if (!comp) return null;
                    const cfg = viewClient.companyConfigs?.[compId] || {};
                    const custom = cfg.customMaterials || cfg.fixedSupports || {};
                    const supports = getCompanySupports(comp);

                    return (
                      <div
                        key={compId}
                        className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
                      >
                        <div className="px-4 py-2.5 bg-indigo-50/60 border-b border-indigo-100 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900">{comp.name}</span>
                            {comp.code && (
                              <span className="text-[10px] bg-white text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded font-bold uppercase">
                                {comp.code}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500 font-medium">
                            {supports.length} {supports.length === 1 ? 'supporto' : 'supporti'}
                          </span>
                        </div>

                        <div className="p-3.5 space-y-3">
                          {supports.map((supportName) => {
                            const supportQty =
                              custom[supportName] !== undefined
                                ? Number(custom[supportName])
                                : cfg.quantity !== undefined
                                ? Number(cfg.quantity)
                                : 1;
                            const { active, total, categories } = getSupportSamplesCounts(
                              cfg,
                              comp,
                              supportName,
                              supportQty
                            );
                            const missingCount = Math.max(0, total - active);

                            return (
                              <div
                                key={supportName}
                                className={`p-3 rounded-xl border space-y-2 ${
                                  supportQty > 0
                                    ? 'bg-slate-50/70 border-slate-200'
                                    : 'bg-slate-100/60 border-slate-200 opacity-75'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                        supportQty > 0
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-rose-50 text-rose-600 border-rose-200'
                                      }`}
                                    >
                                      {supportQty > 0 ? `${supportQty}x` : 'Assente (0)'}
                                    </span>
                                    <span
                                      className={`text-xs font-bold ${
                                        supportQty > 0 ? 'text-slate-800' : 'text-slate-400 line-through'
                                      }`}
                                    >
                                      {supportName}
                                    </span>
                                  </div>

                                  {total > 0 && (
                                    <div className="flex items-center gap-1.5 text-[11px]">
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                                        {active}/{total} presenti
                                      </span>
                                      {missingCount > 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                                          {missingCount} {missingCount === 1 ? 'mancante' : 'mancanti'}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {categories.length > 0 && (
                                  <div className="space-y-2 pt-1.5 border-t border-slate-200/70">
                                    {categories.map((cat) => {
                                      const finishes = Array.isArray(cat.finishes) ? cat.finishes : [];
                                      const activeFins = finishes.filter((f) =>
                                        getSupportFinishState(cfg, supportName, supportQty, f.id)
                                      );
                                      const missingFins = finishes.filter(
                                        (f) =>
                                          !getSupportFinishState(cfg, supportName, supportQty, f.id)
                                      );

                                      return (
                                        <div
                                          key={cat.id}
                                          className="bg-white p-2.5 rounded-lg border border-slate-200/80 space-y-1.5"
                                        >
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="font-bold text-slate-700">{cat.name}</span>
                                            <span className="text-[10px] font-semibold text-slate-500">
                                              {activeFins.length}/{finishes.length} attive
                                            </span>
                                          </div>

                                          {finishes.length === 0 ? (
                                            <div className="text-[10px] text-slate-400 italic">
                                              Nessuna finitura configurata
                                            </div>
                                          ) : (
                                            <div className="flex flex-wrap gap-1">
                                              {activeFins.map((f) => {
                                                const finQty = getSupportFinishQty(
                                                  cfg,
                                                  supportName,
                                                  supportQty,
                                                  f.id
                                                );
                                                return (
                                                  <span
                                                    key={f.id}
                                                    className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded font-semibold"
                                                  >
                                                    ✓ {finQty > 1 ? `${finQty}x ` : ''}{f.name}
                                                  </span>
                                                );
                                              })}
                                              {missingFins.map((f) => (
                                                <span
                                                  key={f.id}
                                                  className="text-[10px] bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded font-semibold line-through"
                                                  title="Finitura mancante in showroom"
                                                >
                                                  ✗ {f.name}
                                                </span>
                                              ))}
                                            </div>
                                          )}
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
                    );
                  })
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewingClientId(null);
                    handleEditClient(viewClient);
                  }}
                  className="px-4 py-2 text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl inline-flex items-center gap-1.5 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Modifica Dotazione</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingClientId(null)}
                  className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition-colors"
                >
                  Chiudi
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
function CompaniesUpdatesTab({ companies, setCompanies, updates, setUpdates, setDeliveries }) {
  const DEFAULT_EQUIPMENT = ['Catalogo', 'Mazzetta Laccati', 'Vetri'];

  const [companyName, setCompanyName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [editingCompanyId, setEditingCompanyId] = useState(null);
  const [companyEquipment, setCompanyEquipment] = useState(DEFAULT_EQUIPMENT);
  const [newEquipInput, setNewEquipInput] = useState('');

  const [editingUpdateId, setEditingUpdateId] = useState(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [updateTitle, setUpdateTitle] = useState('');
  const [updateYear, setUpdateYear] = useState(String(new Date().getFullYear()));
  const [contentItems, setContentItems] = useState([
    { id: 'item_init_1', name: 'Catalogo', qty: 1, linkedEquipment: '' }
  ]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState(1);
  const [newItemLinkedEquipment, setNewItemLinkedEquipment] = useState('');

  // Stato modale Campionario Strutturato per singolo supporto fisso
  const [catalogModal, setCatalogModal] = useState(null); // { companyId, supportName }
  const [modalCategories, setModalCategories] = useState([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [editingFinish, setEditingFinish] = useState(null); // { catId, finId }
  const [editingFinishName, setEditingFinishName] = useState('');
  const [quickFinishesInput, setQuickFinishesInput] = useState({});

  const getSupportFinishesCount = (comp, supportName) => {
    const cats = comp?.equipmentCatalogs?.[supportName]?.categories;
    if (!Array.isArray(cats)) return 0;
    return cats.reduce((sum, cat) => sum + (Array.isArray(cat.finishes) ? cat.finishes.length : 0), 0);
  };

  const openCatalogModal = (comp, supportName) => {
    const existingCats = comp?.equipmentCatalogs?.[supportName]?.categories;
    const cloned = Array.isArray(existingCats)
      ? existingCats.map((cat) => ({
          id: cat.id || 'cat_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
          name: cat.name || '',
          finishes: Array.isArray(cat.finishes)
            ? cat.finishes.map((f) => ({
                id: f.id || 'fin_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
                name: f.name || ''
              }))
            : []
        }))
      : [];
    setModalCategories(cloned);
    setCatalogModal({ companyId: comp.id, supportName });
    setNewCategoryName('');
    setEditingCategoryId(null);
    setEditingCategoryName('');
    setEditingFinish(null);
    setEditingFinishName('');
    setQuickFinishesInput({});
  };

  const handleAddCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (modalCategories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      setNewCategoryName('');
      return;
    }
    setModalCategories((prev) => [
      ...prev,
      {
        id: 'cat_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
        name: trimmed,
        finishes: []
      }
    ]);
    setNewCategoryName('');
  };

  const handleSaveCategoryRename = (catId) => {
    const trimmed = editingCategoryName.trim();
    if (!trimmed) return;
    setModalCategories((prev) =>
      prev.map((c) => (c.id === catId ? { ...c, name: trimmed } : c))
    );
    setEditingCategoryId(null);
    setEditingCategoryName('');
  };

  const handleDeleteCategory = (catId) => {
    setModalCategories((prev) => prev.filter((c) => c.id !== catId));
    if (editingCategoryId === catId) {
      setEditingCategoryId(null);
      setEditingCategoryName('');
    }
    if (editingFinish?.catId === catId) {
      setEditingFinish(null);
      setEditingFinishName('');
    }
  };

  const handleQuickAddFinishes = (catId) => {
    const raw = quickFinishesInput[catId] || '';
    const tokens = raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    setModalCategories((prev) =>
      prev.map((cat) => {
        if (cat.id !== catId) return cat;
        const existingLower = new Set((cat.finishes || []).map((f) => f.name.toLowerCase()));
        const added = [];
        tokens.forEach((tok, idx) => {
          const low = tok.toLowerCase();
          if (!existingLower.has(low)) {
            existingLower.add(low);
            added.push({
              id: 'fin_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).substring(2, 5),
              name: tok
            });
          }
        });
        return {
          ...cat,
          finishes: [...(cat.finishes || []), ...added]
        };
      })
    );
    setQuickFinishesInput((prev) => ({ ...prev, [catId]: '' }));
  };

  const handleSaveFinishRename = (catId, finId) => {
    const trimmed = editingFinishName.trim();
    if (!trimmed) return;
    setModalCategories((prev) =>
      prev.map((cat) =>
        cat.id === catId
          ? {
              ...cat,
              finishes: (cat.finishes || []).map((f) =>
                f.id === finId ? { ...f, name: trimmed } : f
              )
            }
          : cat
      )
    );
    setEditingFinish(null);
    setEditingFinishName('');
  };

  const handleDeleteFinish = (catId, finId) => {
    setModalCategories((prev) =>
      prev.map((cat) =>
        cat.id === catId
          ? { ...cat, finishes: (cat.finishes || []).filter((f) => f.id !== finId) }
          : cat
      )
    );
    if (editingFinish?.catId === catId && editingFinish?.finId === finId) {
      setEditingFinish(null);
      setEditingFinishName('');
    }
  };

  const handleSaveCatalogModal = () => {
    if (!catalogModal) return;
    const { companyId, supportName } = catalogModal;
    setCompanies((prev) =>
      prev.map((c) => {
        if (c.id !== companyId) return c;
        const existingCatalogs =
          c.equipmentCatalogs && typeof c.equipmentCatalogs === 'object'
            ? c.equipmentCatalogs
            : {};
        const safeEquip =
          Array.isArray(c.standardEquipment) && c.standardEquipment.length > 0
            ? c.standardEquipment
            : DEFAULT_EQUIPMENT;
        return {
          ...c,
          standardEquipment: safeEquip,
          equipmentCatalogs: {
            ...existingCatalogs,
            [supportName]: {
              categories: modalCategories
            }
          }
        };
      })
    );
    setCatalogModal(null);
  };

  // Trova l'azienda correntemente selezionata per l'aggiornamento
  const activeCompanyId = selectedCompanyId || (companies[0] && companies[0].id) || '';
  const activeCompany = companies.find((c) => c.id === activeCompanyId);
  const activeCompanySupports =
    activeCompany && Array.isArray(activeCompany.standardEquipment) && activeCompany.standardEquipment.length > 0
      ? activeCompany.standardEquipment
      : DEFAULT_EQUIPMENT;

  const activeCompanyConstraintOptions = useMemo(() => {
    const opts = [];
    activeCompanySupports.forEach((sup) => {
      opts.push({ value: sup, label: `Vincola a: ${sup}` });
      const cats = activeCompany?.equipmentCatalogs?.[sup]?.categories;
      if (Array.isArray(cats)) {
        cats.forEach((cat) => {
          if (cat && cat.name) {
            const val = `${sup} → ${cat.name}`;
            opts.push({ value: val, label: `↳ ${val}` });
          }
        });
      }
    });
    return opts;
  }, [activeCompany, activeCompanySupports]);

  const handleAddEquipmentToForm = (nameToAdd) => {
    const val = (nameToAdd || newEquipInput).trim();
    if (!val) return;
    if (!companyEquipment.some((item) => item.toLowerCase() === val.toLowerCase())) {
      setCompanyEquipment((prev) => [...prev, val]);
    }
    setNewEquipInput('');
  };

  const handleRemoveEquipmentFromForm = (itemToRemove) => {
    setCompanyEquipment((prev) => prev.filter((it) => it !== itemToRemove));
  };

  const handleSaveCompany = (e) => {
    e.preventDefault();
    if (!companyName.trim()) return;
    const cleanEquipment = companyEquipment.map((s) => s.trim()).filter(Boolean);

    if (editingCompanyId) {
      setCompanies((prev) =>
        prev.map((c) =>
          c.id === editingCompanyId
            ? {
                ...c,
                name: companyName.trim(),
                code: companyCode.trim() || companyName.substring(0, 3).toUpperCase(),
                standardEquipment: cleanEquipment
              }
            : c
        )
      );
      setEditingCompanyId(null);
    } else {
      setCompanies((prev) => [
        ...prev,
        {
          id: 'comp_' + Date.now(),
          name: companyName.trim(),
          code: companyCode.trim() || companyName.substring(0, 3).toUpperCase(),
          standardEquipment: cleanEquipment
        }
      ]);
    }
    setCompanyName('');
    setCompanyCode('');
    setCompanyEquipment(DEFAULT_EQUIPMENT);
    setNewEquipInput('');
  };

  const handleAddContentItem = () => {
    if (!newItemName.trim()) return;
    setContentItems((prev) => [
      ...prev,
      {
        id: 'item_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
        name: newItemName.trim(),
        qty: Math.max(1, parseInt(newItemQty, 10) || 1),
        linkedEquipment: newItemLinkedEquipment || ''
      }
    ]);
    setNewItemName('');
    setNewItemQty(1);
    setNewItemLinkedEquipment('');
  };

  const resetUpdateForm = () => {
    setEditingUpdateId(null);
    setUpdateTitle('');
    setUpdateYear(String(new Date().getFullYear()));
    setContentItems([{ id: 'item_' + Date.now(), name: 'Catalogo', qty: 1, linkedEquipment: '' }]);
    setNewItemName('');
    setNewItemQty(1);
    setNewItemLinkedEquipment('');
  };

  const handleSaveUpdate = (e) => {
    e.preventDefault();
    const compId = selectedCompanyId || (companies[0] && companies[0].id);
    if (!updateTitle.trim() || !compId) return;

    if (editingUpdateId) {
      setUpdates((prev) =>
        prev.map((u) =>
          u.id === editingUpdateId
            ? {
                ...u,
                companyId: compId,
                title: updateTitle.trim(),
                year: String(updateYear || new Date().getFullYear()),
                contentItems: [...contentItems]
              }
            : u
        )
      );
    } else {
      setUpdates((prev) => [
        ...prev,
        {
          id: 'upd_' + Date.now(),
          companyId: compId,
          title: updateTitle.trim(),
          year: String(updateYear || new Date().getFullYear()),
          contentItems: [...contentItems],
          createdAt: new Date().toISOString()
        }
      ]);
    }
    resetUpdateForm();
  };

  const handleEditUpdate = (upd) => {
    setEditingUpdateId(upd.id);
    setSelectedCompanyId(upd.companyId);
    setUpdateTitle(upd.title);
    setUpdateYear(String(upd.year || new Date().getFullYear()));
    setContentItems(
      Array.isArray(upd.contentItems)
        ? upd.contentItems.map((it) => ({
            ...it,
            linkedEquipment: it.linkedEquipment || ''
          }))
        : []
    );
  };

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Colonna Sinistra: Gestione Aziende e Dotazione Standard */}
      <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">
            {editingCompanyId ? 'Modifica Azienda Mandante' : '1. Aziende Mandanti'}
          </h3>
          {editingCompanyId && (
            <button
              type="button"
              onClick={() => {
                setEditingCompanyId(null);
                setCompanyName('');
                setCompanyCode('');
                setCompanyEquipment(DEFAULT_EQUIPMENT);
                setNewEquipInput('');
              }}
              className="text-xs text-slate-400 hover:text-slate-600 underline"
            >
              Annulla
            </button>
          )}
        </div>

        <form onSubmit={handleSaveCompany} className="space-y-3">
          <input
            type="text"
            required
            placeholder="Nome Azienda"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Sigla (es. LCF)"
            value={companyCode}
            onChange={(e) => setCompanyCode(e.target.value)}
            className="w-full p-2.5 text-xs border border-slate-200 rounded-xl"
          />

          {/* Configurazione Dotazione Standard / Supporti Fissi */}
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700">
                Dotazione Standard / Supporti Fissi:
              </label>
              <span className="text-[10px] text-slate-400">Supporti showroom cliente</span>
            </div>

            {/* Elenco supporti configurati per l'azienda */}
            <div className="flex flex-wrap gap-1.5">
              {companyEquipment.map((eq) => (
                <span
                  key={eq}
                  className="bg-white border border-slate-200 text-slate-800 text-[11px] font-semibold px-2 py-1 rounded-lg flex items-center gap-1 shadow-xs"
                >
                  <span>{eq}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveEquipmentFromForm(eq)}
                    className="text-rose-500 hover:text-rose-700 ml-0.5 font-bold"
                    title="Rimuovi supporto"
                  >
                    ×
                  </button>
                </span>
              ))}
              {companyEquipment.length === 0 && (
                <span className="text-xs text-slate-400 italic">
                  Nessun supporto configurato.
                </span>
              )}
            </div>

            {/* Input per aggiunta supporto */}
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Nuovo supporto fisso (es. Vetri, Mazzetta...)"
                value={newEquipInput}
                onChange={(e) => setNewEquipInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddEquipmentToForm();
                  }
                }}
                className="flex-1 p-2 text-xs bg-white border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                onClick={() => handleAddEquipmentToForm()}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl"
              >
                + Aggiungi
              </button>
            </div>

            {/* Suggerimenti veloci */}
            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-200/60">
              <span className="text-[10px] text-slate-400 font-semibold mr-1">Predefiniti:</span>
              {['Catalogo', 'Mazzetta Laccati', 'Vetri', 'Campionario Tessuti'].map((sug) => {
                const alreadyAdded = companyEquipment.some(
                  (item) => item.toLowerCase() === sug.toLowerCase()
                );
                if (alreadyAdded) return null;
                return (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => handleAddEquipmentToForm(sug)}
                    className="text-[10px] bg-slate-200/80 hover:bg-indigo-100 hover:text-indigo-700 text-slate-600 px-1.5 py-0.5 rounded transition-colors"
                  >
                    + {sug}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            {editingCompanyId ? 'Salva Modifica Azienda' : '+ Aggiungi Azienda'}
          </button>
        </form>

        {/* Lista Aziende con Supporti Fissi associati */}
        <div className="divide-y divide-slate-100 pt-1">
          {companies.map((comp) => {
            const currentEquip =
              Array.isArray(comp.standardEquipment) && comp.standardEquipment.length > 0
                ? comp.standardEquipment
                : DEFAULT_EQUIPMENT;

            return (
              <div key={comp.id} className="py-3 space-y-2">
                <div className="flex justify-between items-center text-sm font-bold">
                  <div className="flex items-center space-x-2">
                    <span className="text-slate-900">{comp.name}</span>
                    {comp.code && (
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded uppercase font-semibold">
                        {comp.code}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCompanyId(comp.id);
                        setCompanyName(comp.name);
                        setCompanyCode(comp.code || '');
                        setCompanyEquipment(
                          Array.isArray(comp.standardEquipment) && comp.standardEquipment.length > 0
                            ? [...comp.standardEquipment]
                            : DEFAULT_EQUIPMENT
                        );
                        setNewEquipInput('');
                      }}
                      className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg"
                      title="Modifica azienda e dotazione standard"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingCompanyId === comp.id) {
                          setEditingCompanyId(null);
                          setCompanyName('');
                          setCompanyCode('');
                          setCompanyEquipment(DEFAULT_EQUIPMENT);
                        }
                        setCompanies((prev) => prev.filter((c) => c.id !== comp.id));
                        setUpdates((prev) => prev.filter((u) => u.companyId !== comp.id));
                      }}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      title="Elimina azienda"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Dotazione Standard dell'Azienda */}
                <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-600">Dotazione Standard / Supporti Fissi:</span>
                    <span className="text-[10px] text-slate-400">
                      {currentEquip.length} {currentEquip.length === 1 ? 'supporto' : 'supporti'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {currentEquip.map((eq) => {
                      const finishesCount = getSupportFinishesCount(comp, eq);
                      const hasStructure =
                        Array.isArray(comp?.equipmentCatalogs?.[eq]?.categories) &&
                        comp.equipmentCatalogs[eq].categories.length > 0;
                      return (
                        <span
                          key={eq}
                          className={`text-[10px] font-semibold rounded-md border flex items-center shadow-2xs transition-colors ${
                            hasStructure || finishesCount > 0
                              ? 'bg-indigo-50/70 text-indigo-800 border-indigo-200 hover:bg-indigo-100/70'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => openCatalogModal(comp, eq)}
                            className="flex items-center gap-1 px-2 py-0.5 text-left cursor-pointer"
                            title={`Configura categorie e finiture per ${eq}`}
                          >
                            {hasStructure || finishesCount > 0 ? (
                              <FolderOpen className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                            ) : (
                              <Folder className="w-3 h-3 text-slate-400 flex-shrink-0" />
                            )}
                            <span>{eq}</span>
                            {finishesCount > 0 && (
                              <span className="bg-indigo-600 text-white text-[9px] font-bold px-1.5 py-0 rounded-full ml-0.5">
                                {finishesCount}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const updatedList = currentEquip.filter((item) => item !== eq);
                              setCompanies((prev) =>
                                prev.map((c) =>
                                  c.id === comp.id ? { ...c, standardEquipment: updatedList } : c
                                )
                              );
                            }}
                            className="text-slate-400 hover:text-rose-600 font-bold pr-1.5 pl-0.5 border-l border-slate-200/70"
                            title={`Rimuovi ${eq}`}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                    {currentEquip.length === 0 && (
                      <span className="text-[11px] text-slate-400 italic">
                        Nessun supporto fisso configurato.
                      </span>
                    )}
                  </div>

                  {/* Micro-input per aggiunta rapida supporto fisso all'azienda */}
                  <div className="flex gap-1 pt-1">
                    <input
                      type="text"
                      placeholder="+ Aggiungi supporto rapido..."
                      id={`quick-add-${comp.id}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const val = e.currentTarget.value.trim();
                          if (val && !currentEquip.some((x) => x.toLowerCase() === val.toLowerCase())) {
                            const updatedList = [...currentEquip, val];
                            setCompanies((prev) =>
                              prev.map((c) =>
                                c.id === comp.id ? { ...c, standardEquipment: updatedList } : c
                              )
                            );
                            e.currentTarget.value = '';
                          }
                        }
                      }}
                      className="flex-1 px-2 py-1 text-[11px] bg-white border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById(`quick-add-${comp.id}`);
                        if (input) {
                          const val = input.value.trim();
                          if (val && !currentEquip.some((x) => x.toLowerCase() === val.toLowerCase())) {
                            const updatedList = [...currentEquip, val];
                            setCompanies((prev) =>
                              prev.map((c) =>
                                c.id === comp.id ? { ...c, standardEquipment: updatedList } : c
                              )
                            );
                            input.value = '';
                          }
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Colonna Destra: Pubblicazione Aggiornamento e Distinta Materiali */}
      <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">
            {editingUpdateId
              ? 'Modifica Aggiornamento & Distinta Materiali'
              : '2. Pubblica Aggiornamento / Catalogo'}
          </h3>
          {editingUpdateId && (
            <button
              type="button"
              onClick={resetUpdateForm}
              className="text-xs text-slate-500 hover:text-slate-800 underline"
            >
              Annulla Modifica
            </button>
          )}
        </div>

        <form onSubmit={handleSaveUpdate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <select
              required
              value={selectedCompanyId || (companies[0] && companies[0].id) || ''}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="sm:col-span-5 p-2.5 text-xs border border-slate-200 rounded-xl bg-white"
            >
              <option value="">-- Azienda --</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Titolo Aggiornamento"
              value={updateTitle}
              onChange={(e) => setUpdateTitle(e.target.value)}
              className="sm:col-span-5 p-2.5 text-xs border border-slate-200 rounded-xl"
            />
            <input
              type="number"
              required
              value={updateYear}
              onChange={(e) => setUpdateYear(e.target.value)}
              className="sm:col-span-2 p-2.5 text-xs border border-slate-200 rounded-xl text-center font-bold"
            />
          </div>

          {/* Distinta Materiali per Kit con Vincolo Dotazione Cliente su ogni riga */}
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">Distinta Materiali per 1 Kit:</span>
              <span className="text-[11px] text-slate-500">
                {contentItems.length} {contentItems.length === 1 ? 'materiale' : 'materiali'}
              </span>
            </div>

            {/* Righe dei materiali presenti */}
            {contentItems.length === 0 ? (
              <div className="p-3 bg-white rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                Nessun materiale specificato. Aggiungi il primo materiale qui sotto.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {contentItems.map((it) => (
                  <div
                    key={it.id}
                    className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shadow-2xs"
                  >
                    {/* Quantità e Nome del materiale */}
                    <div className="flex items-center space-x-2 min-w-0 flex-1">
                      <span className="bg-slate-100 text-slate-800 font-bold text-xs px-2 py-1 rounded-lg border border-slate-200 flex-shrink-0">
                        {it.qty}x
                      </span>
                      <span className="text-xs font-bold text-slate-800 truncate" title={it.name}>
                        {it.name}
                      </span>
                    </div>

                    {/* Menu opzionale Vincola a dotazione cliente */}
                    <div className="flex items-center space-x-2 flex-shrink-0">
                      <div className="flex items-center space-x-1.5">
                        <label
                          htmlFor={`vincolo-select-${it.id}`}
                          className="text-[11px] font-medium text-slate-500 hidden md:inline"
                        >
                          Vincolo cliente:
                        </label>
                        <select
                          id={`vincolo-select-${it.id}`}
                          value={it.linkedEquipment || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setContentItems((prev) =>
                              prev.map((item) =>
                                item.id === it.id ? { ...item, linkedEquipment: val } : item
                              )
                            );
                          }}
                          className={`text-xs py-1 px-2.5 rounded-lg border focus:ring-2 focus:ring-indigo-500 focus:outline-none transition-colors ${
                            it.linkedEquipment
                              ? 'bg-amber-50 border-amber-300 text-amber-900 font-bold'
                              : 'bg-slate-50 border-slate-200 text-slate-600 font-medium'
                          }`}
                          title="Vincola questo materiale al possesso del supporto fisso da parte del cliente"
                        >
                          <option value="">-- Nessun vincolo cliente (Per tutti) --</option>
                          {activeCompanyConstraintOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => setContentItems((prev) => prev.filter((x) => x.id !== it.id))}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        title="Rimuovi materiale dalla distinta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Inserimento nuovo materiale con menu Vincola a dotazione cliente */}
            <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-600">Aggiungi materiale alla distinta:</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Materiale (es. Listino, Vetro specchio...)"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddContentItem();
                    }
                  }}
                  className="sm:col-span-5 p-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
                <input
                  type="number"
                  min="1"
                  value={newItemQty}
                  onChange={(e) => setNewItemQty(e.target.value)}
                  className="sm:col-span-2 p-2 text-xs bg-white border border-slate-200 rounded-xl text-center font-bold"
                  title="Quantità per kit"
                />
                <select
                  value={newItemLinkedEquipment}
                  onChange={(e) => setNewItemLinkedEquipment(e.target.value)}
                  className="sm:col-span-4 p-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-700"
                  title="Opzionale: vincola a supporto fisso / dotazione cliente"
                >
                  <option value="">-- Nessun vincolo cliente --</option>
                  {activeCompanyConstraintOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddContentItem}
                  className="sm:col-span-1 py-2 px-3 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl flex items-center justify-center transition-colors"
                  title="Aggiungi materiale"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            {editingUpdateId ? 'Salva Modifiche Aggiornamento' : '+ Pubblica Aggiornamento'}
          </button>
        </form>

        {/* Elenco Aggiornamenti Pubblicati */}
        <div className="divide-y divide-slate-100 pt-2">
          {updates.map((upd) => {
            const comp = companies.find((c) => c.id === upd.companyId);
            return (
              <div
                key={upd.id}
                className={`py-3 flex items-start justify-between gap-2 ${
                  editingUpdateId === upd.id ? 'bg-indigo-50/60 p-2 rounded-xl' : ''
                }`}
              >
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <strong className="text-sm text-slate-900">{upd.title}</strong>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                      {comp?.name || 'N.D.'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                      {upd.year}
                    </span>
                  </div>

                  {Array.isArray(upd.contentItems) && upd.contentItems.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {upd.contentItems.map((it) => (
                        <span
                          key={it.id}
                          className="text-[11px] bg-indigo-50 text-indigo-700 px-2 py-1 rounded-lg font-semibold border border-indigo-100 flex items-center gap-1.5"
                        >
                          <span>{it.qty}x {it.name}</span>
                          {it.linkedEquipment && (
                            <span
                              className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] px-1.5 py-0.2 rounded font-bold"
                              title={`Vincolato a dotazione cliente: ${it.linkedEquipment}`}
                            >
                              🔗 {it.linkedEquipment}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 italic">
                      Nessun materiale specificato nella distinta
                    </div>
                  )}
                </div>

                <div className="flex items-center space-x-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditUpdate(upd)}
                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg"
                    title="Modifica aggiornamento e materiali"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingUpdateId === upd.id) resetUpdateForm();
                      setUpdates((prev) => prev.filter((u) => u.id !== upd.id));
                      setDeliveries((prev) => prev.filter((d) => d.updateId !== upd.id));
                    }}
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    title="Elimina aggiornamento"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>

    {catalogModal && (() => {
      const modalCompany = companies.find((c) => c.id === catalogModal.companyId);
      const totalModalFinishes = modalCategories.reduce(
        (sum, cat) => sum + (Array.isArray(cat.finishes) ? cat.finishes.length : 0),
        0
      );

      return (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCatalogModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Header modale */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                  <h3 className="font-bold text-sm text-slate-900 truncate">
                    Struttura Campionario: {catalogModal.supportName}
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {modalCompany?.name || 'Azienda'} • {modalCategories.length}{' '}
                  {modalCategories.length === 1 ? 'categoria' : 'categorie'} • {totalModalFinishes}{' '}
                  {totalModalFinishes === 1 ? 'finitura' : 'finiture'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogModal(null)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold transition-colors"
                title="Chiudi"
                aria-label="Chiudi"
              >
                ×
              </button>
            </div>

            {/* Corpo modale */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50/50">
              {/* Aggiungi nuova categoria */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Nuova Categoria (es. Laccati, Essenza, Vetri)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Nome categoria..."
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCategory();
                      }
                    }}
                    className="flex-1 p-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    + Aggiungi Categoria
                  </button>
                </div>
              </div>

              {/* Elenco categorie */}
              {modalCategories.length === 0 ? (
                <div className="bg-white p-6 rounded-xl border border-dashed border-slate-300 text-center space-y-1">
                  <p className="text-xs font-semibold text-slate-600">
                    Nessuna categoria configurata per "{catalogModal.supportName}".
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Aggiungi una categoria qui sopra (es. Laccati, Essenza, Vetri) e poi inserisci le finiture.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {modalCategories.map((cat) => {
                    const finishes = Array.isArray(cat.finishes) ? cat.finishes : [];
                    const isRenamingCat = editingCategoryId === cat.id;

                    return (
                      <div
                        key={cat.id}
                        className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
                      >
                        {/* Header Categoria */}
                        <div className="px-4 py-2.5 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between gap-2">
                          {isRenamingCat ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={editingCategoryName}
                                onChange={(e) => setEditingCategoryName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveCategoryRename(cat.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingCategoryId(null);
                                  }
                                }}
                                autoFocus
                                className="flex-1 px-2 py-1 text-xs bg-white border border-indigo-300 rounded-lg font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveCategoryRename(cat.id)}
                                className="p-1 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                                title="Conferma nome categoria"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCategoryId(null)}
                                className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 font-bold"
                                title="Annulla"
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-bold text-xs text-slate-800 truncate">
                                  {cat.name}
                                </span>
                                <span className="text-[10px] bg-white border border-slate-200 text-slate-600 font-semibold px-2 py-0.5 rounded-full">
                                  {finishes.length} {finishes.length === 1 ? 'finitura' : 'finiture'}
                                </span>
                              </div>
                              <div className="flex items-center space-x-1 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCategoryId(cat.id);
                                    setEditingCategoryName(cat.name);
                                  }}
                                  className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-white rounded-lg"
                                  title="Rinomina categoria"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCategory(cat.id)}
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg"
                                  title="Elimina categoria"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {/* Finiture della categoria */}
                        <div className="p-3.5 space-y-3">
                          {finishes.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">
                              Nessuna finitura in questa categoria.
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {finishes.map((fin) => {
                                const isRenamingFin =
                                  editingFinish?.catId === cat.id && editingFinish?.finId === fin.id;

                                if (isRenamingFin) {
                                  return (
                                    <div
                                      key={fin.id}
                                      className="flex items-center gap-1 bg-indigo-50 border border-indigo-300 rounded-lg px-1.5 py-0.5"
                                    >
                                      <input
                                        type="text"
                                        value={editingFinishName}
                                        onChange={(e) => setEditingFinishName(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleSaveFinishRename(cat.id, fin.id);
                                          } else if (e.key === 'Escape') {
                                            setEditingFinish(null);
                                          }
                                        }}
                                        autoFocus
                                        className="w-28 px-1.5 py-0.5 text-[11px] bg-white border border-indigo-200 rounded font-semibold"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveFinishRename(cat.id, fin.id)}
                                        className="text-emerald-600 hover:text-emerald-800 font-bold text-xs px-0.5"
                                        title="Salva finitura"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingFinish(null)}
                                        className="text-slate-400 hover:text-slate-700 font-bold text-xs px-0.5"
                                        title="Annulla"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <span
                                    key={fin.id}
                                    className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 text-slate-800 text-[11px] font-semibold px-2 py-1 rounded-lg"
                                  >
                                    <span>{fin.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingFinish({ catId: cat.id, finId: fin.id });
                                        setEditingFinishName(fin.name);
                                      }}
                                      className="text-slate-400 hover:text-indigo-600 ml-0.5"
                                      title={`Rinomina ${fin.name}`}
                                    >
                                      <Edit3 className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteFinish(cat.id, fin.id)}
                                      className="text-slate-400 hover:text-rose-600 font-bold"
                                      title={`Elimina ${fin.name}`}
                                    >
                                      ×
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {/* Inserimento rapido singola finitura o elenco in blocco */}
                          <div className="pt-2 border-t border-slate-100 space-y-1.5">
                            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                              <textarea
                                rows={2}
                                placeholder="Inserisci o incolla finiture separate da virgola o a capo (es. Bianco, Giallo, Rosso)..."
                                value={quickFinishesInput[cat.id] || ''}
                                onChange={(e) =>
                                  setQuickFinishesInput((prev) => ({
                                    ...prev,
                                    [cat.id]: e.target.value
                                  }))
                                }
                                className="flex-1 p-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                              />
                              <button
                                type="button"
                                onClick={() => handleQuickAddFinishes(cat.id)}
                                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl whitespace-nowrap transition-colors"
                              >
                                + Aggiungi Finiture
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer modale */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCatalogModal(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition-colors"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleSaveCatalogModal}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
              >
                Salva Struttura Campionario
              </button>
            </div>
          </div>
        </div>
      );
    })()}
    </>
  );
}

function AgentsManagerTab({ agents, setAgents, clients, setClients }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [editingUserId, setEditingUserId] = useState(null);

  const handleSaveUser = (e) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !password.trim()) return;
    if (editingUserId) {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === editingUserId
            ? { ...a, name: name.trim(), email: email.trim(), password: password.trim() }
            : a
        )
      );
      setEditingUserId(null);
    } else {
      setAgents((prev) => [
        ...prev,
        {
          id: 'ag_' + Date.now(),
          name: name.trim(),
          email: email.trim(),
          password: password.trim(),
          role: 'agent'
        }
      ]);
    }
    setName('');
    setEmail('');
    setPassword('');
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveUser} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <h3 className="font-bold text-sm">
          {editingUserId ? 'Modifica Credenziali' : 'Crea Account Agente'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Nome e Cognome"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="email"
            required
            placeholder="Email Login"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="p-2.5 text-xs border border-slate-200 rounded-xl"
          />
        </div>
        <button type="submit" className="px-5 py-2.5 bg-indigo-600 text-white text-xs font-bold rounded-xl">
          {editingUserId ? 'Salva Credenziali' : '+ Crea Agente'}
        </button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {agents.map((a) => (
          <div key={a.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-700">
                {a.role === 'office' ? 'Sede / Admin' : 'Agente'}
              </span>
              <div className="space-x-1">
                <button
                  onClick={() => {
                    setEditingUserId(a.id);
                    setName(a.name);
                    setEmail(a.email);
                    setPassword(a.password);
                  }}
                  className="p-1 text-slate-400 hover:text-indigo-600"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                {a.role !== 'office' && (
                  <button
                    onClick={() => {
                      setAgents((prev) => prev.filter((x) => x.id !== a.id));
                      setClients((prev) =>
                        prev.map((c) => (c.agentId === a.id ? { ...c, agentId: '' } : c))
                      );
                    }}
                    className="p-1 text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="font-bold text-sm">{a.name}</div>
            <div className="text-xs text-slate-500">{a.email}</div>
            <div className="text-[11px] font-mono text-slate-400">Pass: {a.password}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
