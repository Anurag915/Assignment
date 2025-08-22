import React, { useMemo, useState, useEffect } from "react";
import { motion } from "framer-motion";
import Papa from "papaparse";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Download, Upload, Database, TrendingUp, RefreshCcw, Package2 } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
} from "recharts";

/**
 * SUPPLYCHAIN COPILOT — Inventory Risk & Reorder Optimizer
 * -------------------------------------------------------
 * What it does (all client-side, zero backend):
 * - Ingest SKU master (CSV) or use demo data
 * - Auto ABC classify by Annual Consumption Value
 * - Compute EOQ, dynamic Reorder Point with service level & lead-time variability
 * - Flag stockout risk & immediate buy list
 * - Visualize capital locked by class and risk trend
 * - Export enriched plan as CSV
 *
 * CSV Columns Supported (header case-insensitive):
 * sku, name, monthly_demand, demand_std, lead_time_days, unit_cost, current_stock
 * Optional: order_cost, holding_rate
 * Defaults: order_cost=500, holding_rate=0.2 (20%/yr)
 */

const demoRows = [
  {
    sku: "BRG-6205",
    name: "Deep Groove Ball Bearing 6205",
    monthly_demand: 900,
    demand_std: 150,
    lead_time_days: 12,
    unit_cost: 120,
    current_stock: 700,
  },
  {
    sku: "BLT-M8x25",
    name: "Hex Bolt M8x25 (Zinc)",
    monthly_demand: 4200,
    demand_std: 700,
    lead_time_days: 7,
    unit_cost: 6,
    current_stock: 9000,
  },
  {
    sku: "MTR-1.5kW",
    name: "Induction Motor 1.5kW",
    monthly_demand: 60,
    demand_std: 15,
    lead_time_days: 30,
    unit_cost: 8200,
    current_stock: 40,
  },
  {
    sku: "SEN-TMP",
    name: "Temp Sensor PT100",
    monthly_demand: 500,
    demand_std: 120,
    lead_time_days: 18,
    unit_cost: 450,
    current_stock: 280,
  },
  {
    sku: "PNT-RD",
    name: "Powder Coat Red",
    monthly_demand: 200,
    demand_std: 80,
    lead_time_days: 10,
    unit_cost: 320,
    current_stock: 120,
  },
];

function zFromService(sl) {
  // rough z lookup (80, 85, 90, 95, 97.5, 98, 99)
  if (sl >= 0.99) return 2.33;
  if (sl >= 0.98) return 2.05;
  if (sl >= 0.975) return 1.96;
  if (sl >= 0.95) return 1.65;
  if (sl >= 0.9) return 1.28;
  if (sl >= 0.85) return 1.04;
  return 0.84; // ~80%
}

function computeMetrics(rows, serviceLevel = 0.95, orderCost = 500, holdingRate = 0.2) {
  const sl = serviceLevel;
  const z = zFromService(sl);

  const enriched = rows.map((r) => {
    const md = Number(r.monthly_demand) || 0;
    const sd = Number(r.demand_std) || 0;
    const lt = Number(r.lead_time_days) || 0;
    const c = Number(r.unit_cost) || 0;
    const cs = Number(r.current_stock) || 0;

    const D = md * 12; // annual demand
    const S = Number(r.order_cost ?? orderCost);
    const H = c * Number(r.holding_rate ?? holdingRate);

    const eoq = D && H ? Math.round(Math.sqrt((2 * D * S) / H)) : 0;

    const dailyDemand = (md * 12) / 365;
    const sigmaLT = sd * Math.sqrt(Math.max(lt, 0) / 30);
    const rop = Math.max(0, Math.round(dailyDemand * lt + z * sigmaLT));

    const buyQty = cs < rop ? Math.max(eoq, rop - cs) : 0;
    const stockoutRisk = 1 - sl; // proxy

    const acv = D * c;

    return {
      ...r,
      D,
      S,
      H,
      eoq,
      rop,
      buyQty,
      stockoutRisk,
      acv,
      capital_locked: cs * c,
    };
  });

  // ABC by ACV
  const sorted = [...enriched].sort((a, b) => b.acv - a.acv);
  let cum = 0;
  const total = sorted.reduce((s, x) => s + x.acv, 0) || 1;
  const withABC = sorted.map((x) => {
    cum += x.acv;
    const pct = (cum / total) * 100;
    const cls = pct <= 80 ? "A" : pct <= 95 ? "B" : "C";
    return { ...x, abc: cls };
  });

  return withABC;
}

function csvDownload(rows, filename = "plan.csv") {
  const csv = Papa.unparse(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function PrettyNumber({ value }) {
  return <span className="tabular-nums">{Number(value).toLocaleString()}</span>;
}

export default function App() {
  const [rows, setRows] = useState(demoRows);
  const [serviceLevel, setServiceLevel] = useState(0.95);
  const [orderCost, setOrderCost] = useState(500);
  const [holdingRate, setHoldingRate] = useState(0.2);
  const [query, setQuery] = useState("");

  const data = useMemo(
    () => computeMetrics(rows, serviceLevel, orderCost, holdingRate),
    [rows, serviceLevel, orderCost, holdingRate]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter(
      (r) =>
        String(r.sku).toLowerCase().includes(q) ||
        String(r.name).toLowerCase().includes(q)
    );
  }, [data, query]);

  const summary = useMemo(() => {
    const totalSKUs = data.length;
    const buyNow = data.filter((r) => r.buyQty > 0);
    const cap = data.reduce((s, r) => s + r.capital_locked, 0);
    const byABC = (cls) => data.filter((r) => r.abc === cls);
    return {
      totalSKUs,
      buyCount: buyNow.length,
      cap,
      aCount: byABC("A").length,
      bCount: byABC("B").length,
      cCount: byABC("C").length,
    };
  }, [data]);

  const riskSeries = useMemo(() => {
    return data.map((r) => ({ sku: r.sku, risk: Math.round(r.stockoutRisk * 100) }));
  }, [data]);

  const capSeries = useMemo(() => {
    const bucket = { A: 0, B: 0, C: 0 };
    data.forEach((r) => (bucket[r.abc] += r.capital_locked));
    return [
      { class: "A", capital: Math.round(bucket.A) },
      { class: "B", capital: Math.round(bucket.B) },
      { class: "C", capital: Math.round(bucket.C) },
    ];
  }, [data]);

  function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const cleaned = res.data.map((r) => ({
          sku: r.sku || r.SKU || r.Sku || "",
          name: r.name || r.Name || r.description || "",
          monthly_demand: Number(r.monthly_demand || r.Monthly_Demand || r.monthly || 0),
          demand_std: Number(r.demand_std || r.Demand_Std || r.std || 0),
          lead_time_days: Number(r.lead_time_days || r.lead || r.LeadTime || 0),
          unit_cost: Number(r.unit_cost || r.UnitCost || r.cost || 0),
          current_stock: Number(r.current_stock || r.Stock || r.onhand || 0),
          order_cost: Number(r.order_cost || r.OrderCost || 500),
          holding_rate: Number(r.holding_rate || r.HoldingRate || 0.2),
        }));
        setRows(cleaned.filter((r) => r.sku));
      },
    });
  }

  function exportPlan() {
    const cols = data.map((r) => ({
      SKU: r.sku,
      Name: r.name,
      Class: r.abc,
      Annual_Demand: r.D,
      EOQ: r.eoq,
      ROP: r.rop,
      Current_Stock: r.current_stock,
      Suggested_PO_Qty: r.buyQty,
      Unit_Cost: r.unit_cost,
      Capital_Locked: Math.round(r.capital_locked),
    }));
    csvDownload(cols, "inventory_plan.csv");
  }

  function badgeForABC(cls) {
    if (cls === "A") return <Badge className="bg-black text-white">A</Badge>;
    if (cls === "B") return <Badge className="bg-gray-700 text-white">B</Badge>;
    return <Badge className="bg-gray-400">C</Badge>;
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-white to-slate-50 p-6">
      <div className="mx-auto max-w-7xl">
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">SupplyChain Copilot</h1>
          <p className="text-slate-600 mt-1">Inventory Risk & Reorder Optimizer — upload your SKU list or use demo data. Get immediate buy signals, EOQ/ROP, and ABC classification. Built for manufacturing & supply-chain teams.</p>
        </motion.div>

        {/* Controls */}
        <div className="grid md:grid-cols-3 gap-4 mt-6">
          <Card className="rounded-2xl shadow-sm">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2"><TrendingUp className="h-5 w-5"/> Policy Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-2">
                  <span>Target Service Level</span>
                  <span>{Math.round(serviceLevel * 100)}%</span>
                </div>
                <Slider
                  value={[serviceLevel * 100]}
                  onValueChange={(v) => setServiceLevel(Number(v[0]) / 100)}
                  step={1}
                  min={80}
                  max={99}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500">Order Cost (S)</label>
                  <Input type="number" value={orderCost} onChange={(e) => setOrderCost(Number(e.target.value))} />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Holding Rate (H%)</label>
                  <Input type="number" value={holdingRate} onChange={(e) => setHoldingRate(Number(e.target.value))} />
                </div>
              </div>
              <div className="flex gap-2">
                <label className="sr-only" htmlFor="file">CSV</label>
                <Input id="file" type="file" accept=".csv" onChange={handleFile} />
                <Button variant="secondary" onClick={() => setRows(demoRows)} title="Load demo data"><Database className="h-4 w-4 mr-2"/>Demo</Button>
              </div>
              <div className="flex gap-2">
                <Input placeholder="Search SKU or name…" value={query} onChange={(e) => setQuery(e.target.value)} />
                <Button onClick={exportPlan}><Download className="h-4 w-4 mr-2"/>Export Plan</Button>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl shadow-sm md:col-span-2">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2"><Package2 className="h-5 w-5"/> Portfolio Snapshot</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-white border">
                  <div className="text-xs text-slate-500">Total SKUs</div>
                  <div className="text-2xl font-semibold mt-1"><PrettyNumber value={summary.totalSKUs} /></div>
                </div>
                <div className="p-4 rounded-2xl bg-white border">
                  <div className="text-xs text-slate-500">Buy Now (ROP breached)</div>
                  <div className="text-2xl font-semibold mt-1"><PrettyNumber value={summary.buyCount} /></div>
                </div>
                <div className="p-4 rounded-2xl bg-white border">
                  <div className="text-xs text-slate-500">Capital Locked</div>
                  <div className="text-2xl font-semibold mt-1">₹<PrettyNumber value={summary.cap} /></div>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-6 mt-6">
                <div className="h-64 rounded-2xl border bg-white p-2">
                  <div className="text-sm px-2 pt-2">Stockout Risk by SKU</div>
                  <ResponsiveContainer width="100%" height="90%">
                    <LineChart data={riskSeries} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="sku" hide />
                      <YAxis unit="%" />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="risk" name="Risk %" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div className="h-64 rounded-2xl border bg-white p-2">
                  <div className="text-sm px-2 pt-2">Capital by ABC Class</div>
                  <ResponsiveContainer width="100%" height="90%">
                    <BarChart data={capSeries} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="class" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="capital" name="Capital" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Table */}
        <Card className="rounded-2xl shadow-sm mt-6">
          <CardHeader>
            <CardTitle className="text-lg">Replenishment Workbench</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-3">SKU</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Class</th>
                    <th className="py-2 pr-3">EOQ</th>
                    <th className="py-2 pr-3">ROP</th>
                    <th className="py-2 pr-3">On Hand</th>
                    <th className="py-2 pr-3">Suggest PO</th>
                    <th className="py-2 pr-3">Unit Cost</th>
                    <th className="py-2 pr-3">Capital</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.sku} className="border-b hover:bg-slate-50">
                      <td className="py-2 pr-3 font-medium">{r.sku}</td>
                      <td className="py-2 pr-3">{r.name}</td>
                      <td className="py-2 pr-3">{badgeForABC(r.abc)}</td>
                      <td className="py-2 pr-3"><PrettyNumber value={r.eoq} /></td>
                      <td className="py-2 pr-3"><PrettyNumber value={r.rop} /></td>
                      <td className="py-2 pr-3"><PrettyNumber value={r.current_stock} /></td>
                      <td className="py-2 pr-3">
                        {r.buyQty > 0 ? (
                          <Badge className="bg-emerald-600 hover:bg-emerald-600">Buy {r.buyQty}</Badge>
                        ) : (
                          <Badge variant="outline">OK</Badge>
                        )}
                      </td>
                      <td className="py-2 pr-3">₹<PrettyNumber value={r.unit_cost} /></td>
                      <td className="py-2 pr-3">₹<PrettyNumber value={Math.round(r.capital_locked)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="text-center text-xs text-slate-500 mt-6">
          Built with React, Tailwind, shadcn/ui, Recharts & PapaParse. Client-side only — safe to demo without backend.
        </div>
      </div>
    </div>
  );
}
