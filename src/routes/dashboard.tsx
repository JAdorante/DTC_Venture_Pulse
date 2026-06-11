import { createFileRoute } from "@tanstack/react-router";
import type { Contact } from "@/lib/types";
import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchContacts } from "@/utils/sheets.functions";
import { Users, Flame, Bell, Link2 } from "lucide-react";
import { useDashboardFilters } from "@/lib/dashboard-filter-context";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — VenturePulse" },
      { name: "description", content: "DTC network analytics and insights" },
    ],
  }),
  loader: () => fetchContacts(),
  component: DashboardPage,
});

const CHART_COLORS = [
  "oklch(0.546 0.162 241)",
  "oklch(0.637 0.135 163)",
  "oklch(0.735 0.145 85)",
  "oklch(0.598 0.2 295)",
  "oklch(0.645 0.246 16)",
  "oklch(0.6 0.18 200)",
  "oklch(0.7 0.15 130)",
  "oklch(0.55 0.19 310)",
];

function DashboardPage() {
  const contacts = Route.useLoaderData() as Contact[];
  const { filters } = useDashboardFilters();

  const filtered = useMemo(() => {
    return contacts.filter((c) => {
      if (filters.sector !== "all" && c.sector !== filters.sector) return false;
      if (filters.prime !== "all" && c.prime !== filters.prime) return false;
      if (filters.temperature !== "all" && c.temperature !== filters.temperature) return false;
      if (filters.city !== "all" && c.location !== filters.city) return false;
      if (filters.portfolioCompany !== "all" && !c.portCoIntros.includes(filters.portfolioCompany)) return false;
      return true;
    });
  }, [filters]);

  const hotCount = filtered.filter((c) => c.temperature === "Hot").length;
  const followUpCount = filtered.filter((c) => c.followUpPending).length;
  const totalIntros = filtered.reduce((sum, c) => sum + c.portCoIntros.length, 0);

  // Intros by Prime
  const introsByPrime = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.forEach((c) => {
      map[c.prime] = (map[c.prime] || 0) + c.portCoIntros.length;
    });
    return Object.entries(map).map(([name, intros]) => ({ name, intros }));
  }, [filtered]);

  // Velocity (mock monthly data)
  const velocityData = [
    { month: "Oct", intros: 3 },
    { month: "Nov", intros: 5 },
    { month: "Dec", intros: 4 },
    { month: "Jan", intros: 7 },
    { month: "Feb", intros: 6 },
    { month: "Mar", intros: 9 },
  ];

  // Events distribution
  const eventsDistribution = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.forEach((c) => {
      c.eventsAttended.forEach((ev) => {
        map[ev] = (map[ev] || 0) + 1;
      });
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  // Sector exposure
  const sectorExposure = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.forEach((c) => {
      map[c.sector] = (map[c.sector] || 0) + 1;
    });
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [filtered]);

  // Portfolio Company exposure (intros + events)
  const portCoExposure = useMemo(() => {
    const introMap: Record<string, number> = {};
    const eventMap: Record<string, number> = {};
    filtered.forEach((c) => {
      c.portCoIntros.forEach((co) => {
        introMap[co] = (introMap[co] || 0) + 1;
      });
    });
    // Count events where a portco name appears in event names or interactions
    filtered.forEach((c) => {
      c.eventsAttended.forEach(() => {
        c.portCoIntros.forEach((co) => {
          eventMap[co] = (eventMap[co] || 0) + 1;
        });
      });
    });
    const allCos = [...new Set([...Object.keys(introMap), ...Object.keys(eventMap)])].sort();
    return allCos.map((name) => ({
      name,
      intros: introMap[name] || 0,
      events: eventMap[name] || 0,
    }));
  }, [filtered]);

  // Custom legend renderer for pie chart
  const renderPieLegend = (props: any) => {
    const { payload } = props;
    return (
      <ul className="space-y-1 text-xs pl-2">
        {payload?.map((entry: any, index: number) => (
          <li key={index} className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: entry.color }}
            />
            <span className="text-muted-foreground truncate">{entry.value}</span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-lg font-bold text-foreground">Network Analytics</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Insights across your DTC network
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={Users} label="Network Count" value={filtered.length} />
        <KpiCard icon={Flame} label="Hot Leads" value={hotCount} />
        <KpiCard icon={Bell} label="Follow-ups" value={followUpCount} />
        <KpiCard icon={Link2} label="Total Intros" value={totalIntros} />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">PortCo Intros by Prime</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={introsByPrime}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Bar dataKey="intros" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Intro Activity Velocity</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={velocityData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="intros"
                  stroke={CHART_COLORS[0]}
                  strokeWidth={2}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Events Activity Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-start gap-4">
              <ResponsiveContainer width="55%" height={240}>
                <PieChart>
                  <Pie
                    data={eventsDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    labelLine={false}
                  >
                    {eventsDistribution.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex-1 pt-4">
                {renderPieLegend({
                  payload: eventsDistribution.map((entry, idx) => ({
                    value: entry.name,
                    color: CHART_COLORS[idx % CHART_COLORS.length],
                  })),
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Network Sector Exposure</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={sectorExposure} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis dataKey="name" type="category" width={120} tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Bar dataKey="count" fill={CHART_COLORS[1]} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Portfolio Company Exposure</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={portCoExposure}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={50} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="intros" name="Introductions" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
                <Bar dataKey="events" name="Events" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Users;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center">
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
              {label}
            </p>
            <p className="text-2xl font-bold text-foreground">{value}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
