import React, { useState, useEffect, useMemo } from 'react';
import { supabaseClient } from "@/api/supabaseClient";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    ArrowLeft,
    Calendar,
    Clock,
    Coffee,
    Download,
    Edit,
    MapPin,
    QrCode,
    Mail,
    Phone,
    Briefcase
} from "lucide-react";
import { Link } from "react-router-dom";
import { createPageUrl } from "../utils";
import { eachDayOfInterval, format, isBefore, isValid, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import QRCode from 'qrcode';

const getEffectiveAttendanceStatus = (attendance) => {
    if (!attendance || attendance.status === 'absent' || attendance.status === 'pending') return attendance?.status;
    const checkIn = String(attendance.check_in || '').slice(0, 5);
    const [hours, minutes] = checkIn.split(':').map(Number);
    if (Number.isFinite(hours) && Number.isFinite(minutes) && (hours * 60 + minutes) > (8 * 60 + 10)) {
        return 'late';
    }
    return attendance.status || 'present';
};

export default function EmployeeDetails() {
    const [employeeId, setEmployeeId] = useState(null);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const [formData, setFormData] = useState({});

    const queryClient = useQueryClient();

    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const id = urlParams.get('id');
        setEmployeeId(id);
    }, []);

    const { data: employee } = useQuery({
        queryKey: ['employee', employeeId],
        queryFn: async () => {
            const employees = await supabaseClient.entities.Employee.list();
            return employees.find(e => e.id === employeeId);
        },
        enabled: !!employeeId
    });

    const { data: allAttendances = [] } = useQuery({
        queryKey: ['employeeAttendances', employeeId],
        queryFn: () => supabaseClient.entities.Attendance.filter({ employee_id: employeeId }, '-date', 500),
        enabled: !!employeeId
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }) => supabaseClient.entities.Employee.update(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries(['employee']);
            queryClient.invalidateQueries(['employees']);
            setIsEditDialogOpen(false);
            toast.success('Employé modifié avec succès');
        }
    });

    const handleEdit = () => {
        setFormData(employee);
        setIsEditDialogOpen(true);
    };

    const deleteMutation = useMutation({
        mutationFn: (id) => supabaseClient.entities.Employee.delete(id),
        onSuccess: () => {
            queryClient.invalidateQueries(['employees']);
            toast.success('Employé supprimé définitivement');
            window.location.href = createPageUrl('Employees');
        },
        onError: (error) => {
            toast.error(error?.message || 'Erreur lors de la suppression');
        }
    });

    const handleDelete = () => {
        const confirmed = window.confirm(
            `Supprimer définitivement ${employee.full_name} ?\n\nAttention : son compte d'accès et TOUT son historique de présence seront effacés.`
        );
        if (confirmed) deleteMutation.mutate(employeeId);
    };

    const handleUpdate = (e) => {
        e.preventDefault();
        updateMutation.mutate({ id: employeeId, data: formData });
    };

    const handleGenerateQR = async () => {
        try {
            const qrData = employee.qr_code || `EMP-${employee.employee_code}`;
            const qrImageUrl = await QRCode.toDataURL(qrData, {
                width: 800,
                margin: 4,
                errorCorrectionLevel: 'H',
                color: { dark: '#000000', light: '#FFFFFF' },
            });

            const link = document.createElement('a');
            link.href = qrImageUrl;
            link.download = `QR-${employee.full_name}.png`;
            link.target = '_blank';
            link.click();

            toast.success('QR Code téléchargé');
        } catch (error) {
            toast.error('Erreur lors de la génération du QR Code');
        }
    };

    const filteredAttendances = allAttendances.filter(att => {
        if (startDate && att.date < startDate) return false;
        if (endDate && att.date > endDate) return false;
        return true;
    });

    const calendarAttendances = useMemo(() => {
        if (!startDate) return filteredAttendances;

        const effectiveEndDate = endDate || format(new Date(), 'yyyy-MM-dd');
        const parsedStart = parseISO(startDate);
        const parsedEnd = parseISO(effectiveEndDate);
        if (!isValid(parsedStart) || !isValid(parsedEnd) || startDate > effectiveEndDate) return filteredAttendances;

        const attendanceByDate = new Map(allAttendances.map(attendance => [attendance.date, attendance]));
        const todayString = format(new Date(), 'yyyy-MM-dd');

        return eachDayOfInterval({ start: parsedStart, end: parsedEnd })
        .filter(date => date.getDay() !== 0)
        .map(date => {
            const dateString = format(date, 'yyyy-MM-dd');
            const attendance = attendanceByDate.get(dateString);
            return attendance || {
                id: `calendar-${employeeId}-${dateString}`,
                date: dateString,
                check_in: null,
                check_out: null,
                lunch_start: null,
                lunch_end: null,
                interventions: [],
                hours_worked: null,
                status: isBefore(parseISO(dateString), parseISO(todayString)) ? 'absent' : 'pending',
                isSynthetic: true
            };
        }).sort((a, b) => a.date.localeCompare(b.date));
    }, [allAttendances, employeeId, endDate, filteredAttendances, startDate]);

    const periodAttendances = [...(startDate ? calendarAttendances : filteredAttendances)]
        .map(attendance => ({ ...attendance, status: getEffectiveAttendanceStatus(attendance) }))
        .sort((a, b) => a.date.localeCompare(b.date));

const getStatusBadge = (status) => {
        const variants = {
            present: { className: "bg-green-100 text-green-800 border-green-200", label: "Présent" },
            late: { className: "bg-orange-100 text-orange-800 border-orange-200", label: "Retard" },
            absent: { className: "bg-red-100 text-red-800 border-red-200", label: "Absent" },
            pending: { className: "bg-slate-100 text-slate-600 border-slate-200", label: "En attente" },
            partial: { className: "bg-blue-100 text-blue-800 border-blue-200", label: "Partiel" }
        };
        return variants[status] || variants.present;
    };

    const exportToPDF = () => {
        const printContent = document.getElementById('attendance-table');
        const printWindow = window.open('', '', 'height=600,width=800');
        if (!printWindow || !printContent) return;

        const summaryRows = periodAttendances.filter(att => att.status !== 'pending');
        const summaryPresent = summaryRows.filter(att => att.status === 'present').length;
        const summaryLate = summaryRows.filter(att => att.status === 'late').length;
        const summaryAbsent = summaryRows.filter(att => att.status === 'absent').length;
        const summaryWorkedDays = summaryPresent + summaryLate;
        const summaryRate = summaryWorkedDays + summaryAbsent > 0
            ? Math.round((summaryWorkedDays / (summaryWorkedDays + summaryAbsent)) * 100)
            : 0;

        printWindow.document.write(`
      <html>
        <head>
          <title>Historique - ${employee?.full_name}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            h1 { color: #1f2937; border-bottom: 3px solid #3b82f6; padding-bottom: 10px; }
            .header { margin-bottom: 30px; }
            .info { margin-bottom: 20px; color: #6b7280; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th, td { border: 1px solid #e5e7eb; padding: 12px; text-align: left; }
            th { background-color: #f3f4f6; font-weight: bold; }
            .present { color: #059669; }
            .late { color: #d97706; }
            .absent { color: #dc2626; }
            .pending { color: #64748b; }
            .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 20px 0; }
            .summary-card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; text-align: center; }
            .summary-card strong { display: block; font-size: 24px; margin-top: 4px; }
            .summary-label { color: #6b7280; font-size: 12px; }
            .bg-red-50 { background-color: #fef2f2 !important; }
            .bg-orange-50 { background-color: #fff7ed !important; }
            .bg-green-50 { background-color: #f0fdf4 !important; }
            .bg-slate-50 { background-color: #f8fafc !important; }
            [class*="bg-red-50"] { background-color: #fef2f2 !important; }
            [class*="bg-orange-50"] { background-color: #fff7ed !important; }
            [class*="bg-green-50"] { background-color: #f0fdf4 !important; }
            [class*="bg-slate-50"] { background-color: #f8fafc !important; }
            .bg-red-100 { background-color: #fee2e2 !important; }
            .bg-orange-100 { background-color: #ffedd5 !important; }
            .bg-slate-100 { background-color: #f1f5f9 !important; }
            [class*="bg-red-100"] { background-color: #fee2e2 !important; color: #991b1b !important; }
            [class*="bg-orange-100"] { background-color: #ffedd5 !important; color: #9a3412 !important; }
            [class*="bg-slate-100"] { background-color: #f1f5f9 !important; color: #475569 !important; }
            @media print {
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>Historique de Présence</h1>
            <div class="info">
              <p><strong>Employé:</strong> ${employee?.full_name}</p>
              <p><strong>Département:</strong> ${employee?.department}</p>
              <p><strong>Date d'impression:</strong> ${format(new Date(), 'dd MMMM yyyy', { locale: fr })}</p>
              ${startDate ? `<p><strong>Période:</strong> ${format(new Date(startDate), 'dd/MM/yyyy', { locale: fr })} - ${endDate ? format(new Date(endDate), 'dd/MM/yyyy', { locale: fr }) : 'Aujourd\'hui'}</p>` : ''}
            </div>
          </div>
          <div class="summary">
            <div class="summary-card"><span class="summary-label">Présences</span><strong class="present">${summaryPresent}</strong></div>
            <div class="summary-card"><span class="summary-label">Retards</span><strong class="late">${summaryLate}</strong></div>
            <div class="summary-card"><span class="summary-label">Absences</span><strong class="absent">${summaryAbsent}</strong></div>
            <div class="summary-card"><span class="summary-label">Taux de présence</span><strong>${summaryRate}%</strong></div>
          </div>
          ${printContent.innerHTML}
          <script>
            window.onload = function() { window.print(); window.close(); }
          </script>
        </body>
      </html>
    `);

        printWindow.document.close();
    };

    const totalHours = periodAttendances.reduce((sum, att) => sum + (Number(att.hours_worked) || 0), 0);
    const presentCount = periodAttendances.filter(a => a.status === 'present').length;
    const lateCount = periodAttendances.filter(a => a.status === 'late').length;
    const absentCount = periodAttendances.filter(a => a.status === 'absent').length;

    if (!employee) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-500 border-t-transparent"></div>
            </div>
        );
    }

    return (
        <div className="min-h-screen msa-gradient-soft p-6">
            <div className="max-w-7xl mx-auto space-y-6">
                <Link to={createPageUrl('Employees')}>
                    <Button variant="ghost" className="mb-4">
                        <ArrowLeft className="w-4 h-4 mr-2" />
                        Retour à la liste
                    </Button>
                </Link>

                <Card className="border-0 shadow-2xl">
                    <CardContent className="p-8">
                        <div className="flex flex-col md:flex-row gap-6">
                            <Avatar className="w-32 h-32 ring-4 ring-blue-100">
                                <AvatarImage src={employee.profile_picture} />
                                <AvatarFallback className="msa-gradient text-white text-4xl font-bold">
                                    {employee.full_name?.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                            </Avatar>

                            <div className="flex-1">
                                <div className="flex items-start justify-between mb-4">
                                    <div>
                                        <h1 className="text-3xl font-bold text-gray-900 mb-2">{employee.full_name}</h1>
                                        <p className="text-lg text-gray-600">{employee.position || 'Employé'}</p>
                                    </div>
                                    <Badge className={employee.is_active ? 'bg-green-100 text-green-800 text-base px-4 py-2' : 'bg-gray-100 text-gray-800'}>
                                        {employee.is_active ? 'Actif' : 'Inactif'}
                                    </Badge>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                                    <div className="flex items-center gap-3 text-gray-700">
                                        <Mail className="w-5 h-5 text-blue-500" />
                                        <span>{employee.email}</span>
                                    </div>
                                    {employee.phone && (
                                        <div className="flex items-center gap-3 text-gray-700">
                                            <Phone className="w-5 h-5 text-blue-500" />
                                            <span>{employee.phone}</span>
                                        </div>
                                    )}
                                    <div className="flex items-center gap-3 text-gray-700">
                                        <Briefcase className="w-5 h-5 text-blue-500" />
                                        <span>{employee.department}</span>
                                    </div>
                                    {employee.start_time && (
                                        <div className="flex items-center gap-3 text-gray-700">
                                            <Clock className="w-5 h-5 text-blue-500" />
                                            <span>Début: {employee.start_time}</span>
                                        </div>
                                    )}
                                </div>

                                                                    <div className="flex gap-3">
                                        <Button onClick={handleEdit} variant="outline">
                                            <Edit className="w-4 h-4 mr-2" />
                                            Modifier
                                        </Button>
                                        <Button onClick={handleGenerateQR} variant="outline">
                                            <QrCode className="w-4 h-4 mr-2" />
                                            Télécharger QR Code
                                        </Button>
                                        <Button
                                            onClick={handleDelete}
                                            variant="destructive"
                                            disabled={deleteMutation.isPending}
                                        >
                                            {deleteMutation.isPending ? 'Suppression...' : 'Supprimer le compte'}
                                        </Button>
                                    </div>

                            </div>
                        </div>
                    </CardContent>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                    <Card className="border-0 shadow-lg">
                        <CardContent className="p-6">
                            <div className="text-center">
                                <p className="text-sm text-gray-500 mb-1">Total Présences</p>
                                <p className="text-4xl font-bold text-[#1458B8]">{presentCount}</p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-0 shadow-lg">
                        <CardContent className="p-6">
                            <div className="text-center">
                                <p className="text-sm text-gray-500 mb-1">Retards</p>
                                <p className="text-4xl font-bold text-orange-600">{lateCount}</p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-0 shadow-lg">
                        <CardContent className="p-6">
                            <div className="text-center">
                                <p className="text-sm text-gray-500 mb-1">Absences</p>
                                <p className="text-4xl font-bold text-red-600">{absentCount}</p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-0 shadow-lg">
                        <CardContent className="p-6">
                            <div className="text-center">
                                <p className="text-sm text-gray-500 mb-1">Heures Totales</p>
                                <p className="text-4xl font-bold text-green-600">{totalHours.toFixed(1)}h</p>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <Card className="border-0 shadow-2xl">
                    <CardHeader className="border-b msa-gradient-soft">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                            <CardTitle className="text-xl flex items-center gap-2">
                                <Calendar className="w-5 h-5" />
                                Historique des Pointages
                            </CardTitle>
                            <div className="flex flex-col md:flex-row gap-3">
                                <Input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    placeholder="Date début"
                                    className="bg-white"
                                />
                                <Input
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    placeholder="Date fin"
                                    className="bg-white"
                                />
                                <Button onClick={exportToPDF} className="msa-gradient">
                                    <Download className="w-4 h-4 mr-2" />
                                    Exporter PDF
                                </Button>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="p-6">
                        <div id="attendance-table">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Date</TableHead>
                                        <TableHead>Arrivée</TableHead>
                                        <TableHead>Départ</TableHead>
                                        <TableHead>Pause</TableHead>
                                        <TableHead>Interventions</TableHead>
                                        <TableHead>Heures</TableHead>
                                        <TableHead>Statut</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {periodAttendances.map((attendance) => {
                                        const statusInfo = getStatusBadge(attendance.status);
                                        return (
                                            <TableRow key={attendance.id} className={attendance.status === 'late' ? 'bg-orange-50' : attendance.status === 'absent' ? 'bg-red-50' : attendance.status === 'pending' ? 'bg-slate-50' : 'bg-green-50/30'}>
                                                <TableCell className="font-medium">
                                                    {format(new Date(attendance.date), 'dd MMMM yyyy', { locale: fr })}
                                                </TableCell>
                                                <TableCell className={attendance.status === 'late' ? 'font-bold text-orange-700' : ''}>{attendance.check_in || '—'}</TableCell>
                                                <TableCell>{attendance.check_out || '-'}</TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {attendance.lunch_start ? (
                                                        <div className="flex items-center gap-1 text-orange-600">
                                                            <Coffee className="w-3 h-3" />
                                                            <span className="text-sm">{attendance.lunch_start} → {attendance.lunch_end || 'en cours'}</span>
                                                        </div>
                                                    ) : '-'}
                                                </TableCell>
                                                <TableCell className="min-w-[180px]">
                                                    {Array.isArray(attendance.interventions) && attendance.interventions.length > 0 ? (
                                                        <div className="space-y-1">
                                                            {attendance.interventions.map((intervention, index) => (
                                                                <div key={index} className="flex items-start gap-1 text-blue-700">
                                                                    <MapPin className="w-3 h-3 mt-0.5 flex-shrink-0" />
                                                                    <div className="text-sm">
                                                                        <span>{intervention.departure_time || '--:--'} → {intervention.return_time || 'en cours'}</span>
                                                                        {intervention.location && <span className="block text-xs text-slate-400">{intervention.location}</span>}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : '-'}
                                                </TableCell>
                                                <TableCell>
                                                    {attendance.hours_worked ? `${Number(attendance.hours_worked).toFixed(1)}h` : '-'}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge className={`${statusInfo.className} border`}>
                                                        {statusInfo.label}
                                                    </Badge>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            {periodAttendances.length === 0 && (
                                <div className="text-center py-12 text-gray-400">
                                    Aucun enregistrement pour cette période
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Modifier l'employé</DialogTitle>
                    </DialogHeader>
                    <form onSubmit={handleUpdate} className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Nom complet</Label>
                                <Input
                                    value={formData.full_name || ''}
                                    onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Email</Label>
                                <Input
                                    type="email"
                                    value={formData.email || ''}
                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Téléphone</Label>
                                <Input
                                    value={formData.phone || ''}
                                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Département</Label>
                                <Select
                                    value={formData.department || ''}
                                    onValueChange={(value) => setFormData({ ...formData, department: value })}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="Direction">Direction</SelectItem>
                                        <SelectItem value="Ressources Humaines">Ressources Humaines</SelectItem>
                                        <SelectItem value="IT">IT</SelectItem>
                                        <SelectItem value="Finance">Finance</SelectItem>
                                        <SelectItem value="Marketing">Marketing</SelectItem>
                                        <SelectItem value="Operations">Operations</SelectItem>
                                        <SelectItem value="Ventes">Ventes</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label>Poste</Label>
                                <Input
                                    value={formData.position || ''}
                                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Heure de début</Label>
                                <Input
                                    type="time"
                                    value={formData.start_time || ''}
                                    onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                                />
                            </div>
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setIsEditDialogOpen(false)}>
                                Annuler
                            </Button>
                            <Button type="submit" className="msa-gradient">
                                Sauvegarder
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
