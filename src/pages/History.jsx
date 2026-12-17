import React, { useMemo, useState } from 'react';
import { supabaseClient } from "@/api/supabaseClient";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Calendar, Clock, Download, Search } from "lucide-react";
import { eachDayOfInterval, format, isBefore, isValid, parseISO, startOfMonth } from "date-fns";
import { fr } from "date-fns/locale";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/StatePanel";

const today = () => format(new Date(), 'yyyy-MM-dd');

const getStatusInfo = (status) => {
    const variants = {
        present: { className: "bg-green-100 text-green-800 border-green-200", rowClass: "bg-green-50/30", label: "Présent" },
        late: { className: "bg-orange-100 text-orange-800 border-orange-200", rowClass: "bg-orange-50/60", label: "Retard" },
        absent: { className: "bg-red-100 text-red-800 border-red-200", rowClass: "bg-red-50/70", label: "Absent" },
        pending: { className: "bg-slate-100 text-slate-600 border-slate-200", rowClass: "bg-slate-50/60", label: "En attente" },
        partial: { className: "bg-blue-100 text-blue-800 border-blue-200", rowClass: "bg-blue-50/40", label: "Partiel" }
    };
    return variants[status] || variants.present;
};

const toDateString = (date) => format(date, 'yyyy-MM-dd');

export default function History() {
    const [searchTerm, setSearchTerm] = useState('');
    const [startDate, setStartDate] = useState(toDateString(startOfMonth(new Date())));
    const [endDate, setEndDate] = useState(today());

    const { data: attendances = [], isLoading: attendancesLoading } = useQuery({
        queryKey: ['allHistory'],
        queryFn: () => supabaseClient.entities.Attendance.list('-date', 5000)
    });

    const { data: employees = [], isLoading: employeesLoading } = useQuery({
        queryKey: ['historyEmployees'],
        queryFn: () => supabaseClient.entities.Employee.list('full_name', 2000)
    });

    const isLoading = attendancesLoading || employeesLoading;

    const dailyRows = useMemo(() => {
        if (!startDate || !endDate || startDate > endDate || employees.length === 0) return [];

        const parsedStart = parseISO(startDate);
        const parsedEnd = parseISO(endDate);
        if (!isValid(parsedStart) || !isValid(parsedEnd)) return [];

        const dates = eachDayOfInterval({ start: parsedStart, end: parsedEnd })
            .filter((date) => date.getDay() !== 0);
        const attendanceByEmployeeAndDate = new Map(
            attendances.map((attendance) => [`${attendance.employee_id}-${attendance.date}`, attendance])
        );
        const todayString = today();

        return dates.flatMap((date) => {
            const dateString = toDateString(date);
            return employees.map((employee) => {
                const attendance = attendanceByEmployeeAndDate.get(`${employee.id}-${dateString}`);
                const isPastDate = isBefore(parseISO(dateString), parseISO(todayString));
                const status = attendance?.status || (isPastDate ? 'absent' : 'pending');
                return {
                    ...(attendance || {}),
                    id: attendance?.id || `calendar-${employee.id}-${dateString}`,
                    date: dateString,
                    employee_id: employee.id,
                    employee_name: employee.full_name || employee.email || 'Employé',
                    check_in: attendance?.check_in || null,
                    check_out: attendance?.check_out || null,
                    status,
                    isSynthetic: !attendance
                };
            });
        }).sort((a, b) => `${a.date}-${a.employee_name}`.localeCompare(`${b.date}-${b.employee_name}`));
    }, [attendances, employees, startDate, endDate]);

    const filteredAttendances = dailyRows.filter((attendance) =>
        attendance.employee_name?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const counts = useMemo(() => filteredAttendances.reduce((acc, row) => {
        acc[row.status] = (acc[row.status] || 0) + 1;
        return acc;
    }, {}), [filteredAttendances]);

    const exportToCSV = () => {
        const headers = ['Date', 'Employé', 'Arrivée', 'Départ', 'Pause', 'Interventions', 'Heures', 'Statut'];
        const rows = filteredAttendances.map((att) => [
            att.date,
            att.employee_name,
            att.check_in || '-',
            att.check_out || '-',
            att.lunch_start ? `${att.lunch_start} → ${att.lunch_end || 'en cours'}` : '-',
            Array.isArray(att.interventions) && att.interventions.length > 0
                ? att.interventions.map((item) => `${item.departure_time || '--:--'} → ${item.return_time || 'en cours'}${item.location ? ` (${item.location})` : ''}`).join(' | ')
                : '-',
            Number.isFinite(Number(att.hours_worked)) ? Number(att.hours_worked).toFixed(2) : '-',
            getStatusInfo(att.status).label
        ]);

        const csv = [headers, ...rows]
            .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
            .join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `historique-${startDate}-${endDate}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
    };

    return (
        <div className="min-h-screen msa-gradient-soft p-6">
            <div className="max-w-7xl mx-auto space-y-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
                    <div>
                        <h1 className="text-4xl font-bold text-gray-900 mb-2">Historique</h1>
                        <p className="text-gray-500">Suivi quotidien des présences, retards et absences</p>
                    </div>
                    <Button onClick={exportToCSV} variant="outline" className="border-2" disabled={filteredAttendances.length === 0}>
                        <Download className="w-4 h-4 mr-2" />
                        Exporter CSV
                    </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="relative md:col-span-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                        <Input
                            placeholder="Rechercher un employé..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-10 py-6 bg-white border-0 shadow-lg"
                        />
                    </div>
                    <label className="relative">
                        <span className="sr-only">Date de début</span>
                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                        <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="pl-10 py-6 bg-white border-0 shadow-lg" />
                    </label>
                    <label className="relative">
                        <span className="sr-only">Date de fin</span>
                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                        <Input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className="pl-10 py-6 bg-white border-0 shadow-lg" />
                    </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/85 border border-white/70 p-4 shadow-lg">
                    <span className="text-sm font-semibold text-slate-700 mr-1">Légende :</span>
                    {['present', 'late', 'absent', 'pending'].map((status) => (
                        <div key={status} className="flex items-center gap-2 text-sm text-slate-600">
                            <span className={`h-3 w-3 rounded-full ${status === 'present' ? 'bg-green-500' : status === 'late' ? 'bg-orange-500' : status === 'absent' ? 'bg-red-500' : 'bg-slate-400'}`} />
                            {getStatusInfo(status).label}
                        </div>
                    ))}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Card className="border-0 shadow-lg"><CardContent className="p-4"><p className="text-xs text-slate-500">Présents</p><p className="text-2xl font-bold text-green-700">{counts.present || 0}</p></CardContent></Card>
                    <Card className="border-0 shadow-lg"><CardContent className="p-4"><p className="text-xs text-slate-500">Retards</p><p className="text-2xl font-bold text-orange-600">{counts.late || 0}</p></CardContent></Card>
                    <Card className="border-0 shadow-lg"><CardContent className="p-4"><p className="text-xs text-slate-500">Absences</p><p className="text-2xl font-bold text-red-600">{counts.absent || 0}</p></CardContent></Card>
                    <Card className="border-0 shadow-lg"><CardContent className="p-4"><p className="text-xs text-slate-500">En attente</p><p className="text-2xl font-bold text-slate-600">{counts.pending || 0}</p></CardContent></Card>
                </div>

                <Card className="border-0 shadow-2xl">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <Clock className="w-5 h-5" />
                            <span>{filteredAttendances.length} journées affichées</span>
                            <span className="text-sm font-normal text-slate-400">({employees.length} employés)</span>
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {isLoading ? (
                            <div className="py-8"><StatePanel type="loading" title="Chargement de l’historique" description="Nous récupérons les présences de l’équipe..." /></div>
                        ) : filteredAttendances.length > 0 ? (
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Employé</TableHead>
                                            <TableHead>Arrivée</TableHead>
                                            <TableHead>Départ</TableHead>
                                            <TableHead>Pause</TableHead>
                                            <TableHead>Interventions</TableHead>
                                            <TableHead>Heures</TableHead>
                                            <TableHead>Statut</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredAttendances.map((attendance) => {
                                            const statusInfo = getStatusInfo(attendance.status);
                                            return (
                                                <TableRow key={attendance.id} className={statusInfo.rowClass}>
                                                    <TableCell className="font-medium whitespace-nowrap">{format(parseISO(attendance.date), 'dd MMM yyyy', { locale: fr })}</TableCell>
                                                    <TableCell className="font-medium">{attendance.employee_name}</TableCell>
                                                    <TableCell className={attendance.status === 'late' ? 'font-bold text-orange-700' : ''}>{attendance.check_in || '—'}</TableCell>
                                                    <TableCell>{attendance.check_out || '—'}</TableCell>
                                                    <TableCell className="whitespace-nowrap">{attendance.lunch_start ? `${attendance.lunch_start} → ${attendance.lunch_end || 'en cours'}` : '—'}</TableCell>
                                                    <TableCell className="min-w-[200px]">
                                                        {Array.isArray(attendance.interventions) && attendance.interventions.length > 0 ? (
                                                            <div className="space-y-1">{attendance.interventions.map((intervention, index) => <div key={`${attendance.id}-intervention-${index}`} className="text-sm"><span className="font-medium">{intervention.departure_time || '--:--'} → {intervention.return_time || 'en cours'}</span>{intervention.location && <span className="text-slate-500"> · {intervention.location}</span>}</div>)}</div>
                                                        ) : '—'}
                                                    </TableCell>
                                                    <TableCell>{Number.isFinite(Number(attendance.hours_worked)) ? `${Number(attendance.hours_worked).toFixed(1)}h` : '—'}</TableCell>
                                                    <TableCell><Badge className={`${statusInfo.className} border`}>{statusInfo.label}</Badge></TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                        ) : (
                            <div className="py-8"><StatePanel type="empty" title="Aucune journée à afficher" description="Vérifiez la période sélectionnée ou le nom de l’employé." /></div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
