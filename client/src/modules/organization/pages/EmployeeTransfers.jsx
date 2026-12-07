
import { useEffect, useMemo, useState } from "react";
import {
    Plus,
    RefreshCw,
    Search,
    X,
    Eye,
    Send,
    CheckCircle,
    XCircle,
    Ban,
    ArrowLeftRight,
    History,
    Wrench,
} from "lucide-react";

import {
    RECORD_TYPES,
    TRANSFER_TYPES,
    TRANSFER_STATUSES,
    correctEmployeeRecord,
    listEmployeeTransfers,
    getEmployeeTransfer,
    createEmployeeTransfer,
    submitEmployeeTransfer,
    reviewEmployeeTransfer,
    cancelEmployeeTransfer,
    applyEmployeeTransfer,
} from "../services/employeeTransferService";

import { listCompanies } from "../services/organizationService";
import { listBusinessUnits } from "../services/businessUnitService";
import { listDepartments } from "../services/departmentService";
import { listDesignations } from "../services/designationService";
import { listJobLevels } from "../services/jobLevelService";
import { listLocations } from "../services/locationService";
import { errMsg } from "../../../api";
import api from "../../../api";

const EMPTY_FORM = {
    employeeId: "",
    transferType: "Multiple Changes",
    company: "",
    businessUnit: "",
    department: "",
    subDepartment: "",
    designation: "",
    jobLevel: "",
    location: "",
    reportingManager: "",
    functionalManager: "",
    projectManagers: [],
    siteManager: "",
    effectiveDate: "",
    reason: "",
    backdatedReason: "",
    notes: "",
};

const getId = (value) =>
    typeof value === "object" && value !== null
        ? value._id
        : value || "";

const inputClass =
    "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const labelClass = "mb-1 block text-sm font-medium text-gray-700";
const getEmployeeName = (employee) => {
    if (!employee) return "";

    return (
        employee.user?.name ||
        [
            employee.personal?.firstName,
            employee.personal?.middleName,
            employee.personal?.lastName,
        ]
            .filter(Boolean)
            .join(" ") ||
        employee.employeeId
    );
};

const getEmployeeAssignment = (employee) => ({
    company: getId(employee.company),
    businessUnit: getId(employee.businessUnitId),
    department: getId(employee.departmentId),
    subDepartment: getId(employee.subDepartmentId),
    designation: getId(employee.designationId),
    jobLevel: getId(employee.jobLevelId),
    location: getId(employee.locationId),
    reportingManager: getId(employee.manager),
    functionalManager: getId(employee.functionalManager),
    projectManagers: Array.isArray(employee.projectManagers)
        ? employee.projectManagers.map(getId).filter(Boolean)
        : [],
    siteManager: getId(employee.siteManager),
});
export default function EmployeeTransfers() {
    const [companies, setCompanies] = useState([]);
    const [businessUnits, setBusinessUnits] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [designations, setDesignations] = useState([]);
    const [jobLevels, setJobLevels] = useState([]);
    const [locations, setLocations] = useState([]);
    const [employees, setEmployees] = useState([]);
    // Ids of employees who may be a reporting manager (server rule).
    const [managerIds, setManagerIds] = useState(() => new Set());

    const [transfers, setTransfers] = useState([]);
    const [pagination, setPagination] = useState({
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 1,
    });

    const [selectedCompany, setSelectedCompany] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [typeFilter, setTypeFilter] = useState("all");
    const [search, setSearch] = useState("");

    const [form, setForm] = useState(EMPTY_FORM);
    const [showForm, setShowForm] = useState(false);
    // "transfer": a draft for approval; "correction": HR fixes a mistake in
    // the record at once, kept in the history as a correction.
    const [formMode, setFormMode] = useState("transfer");
    const correcting = formMode === "correction";
    const [selectedTransfer, setSelectedTransfer] = useState(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [rejectionReason, setRejectionReason] = useState("");

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const handleEmployeeChange = (employeeId) => {
        const employee = employees.find(
            (item) => item._id === employeeId
        );

        if (!employee) {
            setForm(EMPTY_FORM);
            return;
        }

        const assignment = getEmployeeAssignment(employee);

        setForm({
            ...EMPTY_FORM,
            employeeId,
            ...assignment,
        });

        if (assignment.company) {
            setSelectedCompany(assignment.company);
        }
    };
    const openCreateForm = (mode = "transfer") => {
        setError("");
        setMessage("");
        setForm(EMPTY_FORM);
        setFormMode(mode);
        setShowForm(true);
    };
    const handleCreateTransfer = async (e) => {
        e.preventDefault();

        if (!form.employeeId || !form.company || (!correcting && !form.effectiveDate) || !form.reason.trim()) {
            setError("Please fill all required fields.");
            return;
        }

        if (correcting) {
            if (form.reason.trim().length < 10) {
                setError("Say what was wrong, in at least 10 characters.");
                return;
            }
            try {
                setSaving(true);
                setError("");
                setMessage("");
                await correctEmployeeRecord(form.employeeId, {
                    to: {
                        company: form.company,
                        businessUnit: form.businessUnit || null,
                        department: form.department || null,
                        subDepartment: form.subDepartment || null,
                        designation: form.designation || null,
                        jobLevel: form.jobLevel || null,
                        location: form.location || null,
                        reportingManager: form.reportingManager || null,
                        functionalManager: form.functionalManager || null,
                        projectManagers: form.projectManagers,
                        siteManager: form.siteManager || null,
                    },
                    reason: form.reason.trim(),
                });
                setMessage("Record corrected. It shows as a correction in the employee's history.");
                setForm(EMPTY_FORM);
                setShowForm(false);
                await loadEmployees();
            } catch (err) {
                setError(errMsg(err));
            } finally {
                setSaving(false);
            }
            return;
        }

        try {
            setSaving(true);
            setError("");
            setMessage("");

            const payload = {
                employeeId: form.employeeId,
                transferType: form.transferType,
                to: {
                    company: form.company,
                    businessUnit: form.businessUnit || null,
                    department: form.department || null,
                    subDepartment: form.subDepartment || null,
                    designation: form.designation || null,
                    jobLevel: form.jobLevel || null,
                    location: form.location || null,
                    reportingManager: form.reportingManager || null,
                    functionalManager: form.functionalManager || null,
                    projectManagers: form.projectManagers,
                    siteManager: form.siteManager || null,
                },
                effectiveDate: form.effectiveDate,
                reason: form.reason.trim(),
                backdatedReason: form.backdatedReason.trim(),
                notes: form.notes.trim(),
            };

            await createEmployeeTransfer(payload);

            setMessage("Transfer draft created successfully.");
            setForm(EMPTY_FORM);
            setShowForm(false);
            await loadTransfers(1);
        } catch (err) {
            setError(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const handleTransferAction = async (action, decision = "", reason = "") => {
    if (!selectedTransfer?._id || actionLoading) return;

    try {
        setActionLoading(true);
        setError("");
        setMessage("");

        let response;

        switch (action) {
            case "submit":
                response = await submitEmployeeTransfer(selectedTransfer._id);
                break;

            case "approve":
                response = await reviewEmployeeTransfer(
                    selectedTransfer._id,
                    "Approved"
                );
                break;

            case "reject":
                if (reason.trim().length < 5) {
                    setError("Rejection reason must contain at least 5 characters.");
                    return;
                }

                response = await reviewEmployeeTransfer(
                    selectedTransfer._id,
                    "Rejected",
                    reason.trim()
                );
                break;

            case "cancel":
                response = await cancelEmployeeTransfer(selectedTransfer._id);
                break;

            case "apply":
                response = await applyEmployeeTransfer(selectedTransfer._id);
                break;

            default:
                return;
        }

        setMessage(response?.message || "Transfer action completed successfully.");
        setRejectionReason("");

        const updatedTransfer = await getEmployeeTransfer(selectedTransfer._id);
        setSelectedTransfer(updatedTransfer);

        await loadTransfers(pagination.page);
    } catch (err) {
        setError(errMsg(err));
    } finally {
        setActionLoading(false);
    }
};
    const loadCompanies = async () => {
        const data = await listCompanies("active");
        const items = Array.isArray(data)
            ? data
            : data.companies || [];

        setCompanies(items);

        if (!selectedCompany && items.length) {
            setSelectedCompany(items[0]._id);
        }
    };

    const loadEmployees = async () => {
        const allEmployees = [];
        let page = 1;
        let totalPages = 1;

        do {
            const { data } = await api.get("/employees", {
                params: { page, limit: 100 },
            });

            allEmployees.push(...(data.items || []));
            totalPages = data.pages || 1;
            page += 1;
        } while (page <= totalPages);

        setEmployees(
            allEmployees.filter((employee) =>
                ["active", "probation"].includes(employee.employmentStatus)
            )
        );

        const options = await api.get("/employees/manager-options");
        setManagerIds(new Set((options.data.items || []).map((item) => item._id)));
    };
    const loadLookups = async (companyId) => {
        if (!companyId) {
            setBusinessUnits([]);
            setDepartments([]);
            setDesignations([]);
            setJobLevels([]);
            setLocations([]);
            return;
        }

        const [
            units,
            departmentItems,
            designationItems,
            levelItems,
            locationItems,
        ] = await Promise.all([
            listBusinessUnits(companyId, "active"),
            listDepartments({ company: companyId, status: "active" }),
            listDesignations({ company: companyId, status: "active" }),
            listJobLevels(companyId, "active"),
            listLocations({ company: companyId, status: "active" }),
        ]);

        setBusinessUnits(units);
        setDepartments(departmentItems);
        setDesignations(designationItems);
        setJobLevels(levelItems);
        setLocations(locationItems);
    };

    const loadTransfers = async (page = 1) => {
        try {
            setLoading(true);
            setError("");

            const data = await listEmployeeTransfers({
                status: statusFilter,
                transferType: typeFilter,
                page,
                limit: 20,
            });

            setTransfers(data.transfers || []);
            setPagination(
                data.pagination || {
                    total: 0,
                    page: 1,
                    limit: 20,
                    totalPages: 1,
                }
            );
        } catch (err) {
            setError(errMsg(err));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        Promise.all([
            loadCompanies(),
            loadEmployees(),
        ]).catch((err) => setError(errMsg(err)));
    }, []);

    useEffect(() => {
        if (selectedCompany) {
            loadLookups(selectedCompany).catch((err) =>
                setError(errMsg(err))
            );
        }
    }, [selectedCompany]);

    useEffect(() => {
        loadTransfers(1);
    }, [statusFilter, typeFilter]);

    const filteredTransfers = useMemo(() => {
        const term = search.trim().toLowerCase();

        if (!term) return transfers;

        return transfers.filter((item) =>
            [
                item.transferNumber,
                item.employee?.employeeId,
                item.employee?.user?.name,
                item.employee?.user?.email,
                item.transferType,
                item.status,
            ]
                .filter(Boolean)
                .some((value) =>
                    String(value).toLowerCase().includes(term)
                )
        );
    }, [transfers, search]);

    return (
        <div className="space-y-6 p-4 md:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">
                        Employee Transfers
                    </h1>
                    <p className="mt-1 text-sm text-gray-500">
                        Manage employee transfers, approvals and transfer audit history.
                    </p>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => openCreateForm("correction")}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
                    >
                        <Wrench size={18} aria-hidden="true" />
                        Correct a mistake
                    </button>
                    <button
                        type="button"
                        onClick={() => openCreateForm("transfer")}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                    >
                        <Plus size={18} />
                        New Transfer
                    </button>
                </div>
            </div>
            {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                </div>
            )}

            {message && (
                <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
                    {message}
                </div>
            )}
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                        <label className={labelClass}>Search Transfers</label>
                        <div className="relative">
                            <Search
                                size={18}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                            />
                            <input
                                type="text"
                                className={`${inputClass} pl-10`}
                                placeholder="Transfer number, employee..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                            />
                        </div>
                    </div>

                    <div>
                        <label className={labelClass}>Filter by Status</label>
                        <select
                            className={inputClass}
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                        >
                            <option value="all">All Statuses</option>
                            {TRANSFER_STATUSES.map((status) => (
                                <option key={status} value={status}>
                                    {status}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className={labelClass}>Filter by Transfer Type</label>
                        <select
                            className={inputClass}
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value)}
                        >
                            <option value="all">All Transfer Types</option>
                            {RECORD_TYPES.map((type) => (
                                <option key={type} value={type}>
                                    {type}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>
            {showForm && (

                <form
                    onSubmit={handleCreateTransfer}
                    className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
                >
                    <div className="mb-5 flex items-center justify-between">
                        <div>
                            <h2 className="text-lg font-semibold text-gray-900">
                                {correcting ? "Correct a mistake" : "Create Employee Transfer"}
                            </h2>
                            {correcting && (
                                <p className="mt-1 max-w-2xl text-sm text-gray-500">
                                    For a record that was entered wrongly. The change applies at once, without approval, and the employee&apos;s
                                    history shows it as a correction with your reason, not as a transfer. For a real move or promotion, use New Transfer.
                                </p>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowForm(false)}
                            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div className="mt-5 max-w-xl">
                        <label className={labelClass}>
                            Select Employee <span className="text-red-500">*</span>
                        </label>

                        <select
                            className={inputClass}
                            value={form.employeeId}
                            onChange={(e) => handleEmployeeChange(e.target.value)}
                            required
                        >
                            <option value="">Select an employee</option>

                            {employees.map((employee) => (
                                <option key={employee._id} value={employee._id}>
                                    {getEmployeeName(employee)} ({employee.employeeId})
                                </option>
                            ))}
                        </select>

                        <p className="mt-1 text-xs text-gray-500">
                            Only active and probation employees are listed.
                        </p>
                    </div>
                    {!correcting && (
                    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div>
                            <label className={labelClass}>
                                Transfer Type <span className="text-red-500">*</span>
                            </label>

                            <select
                                className={inputClass}
                                value={form.transferType}
                                onChange={(e) =>
                                    setForm((prev) => ({
                                        ...prev,
                                        transferType: e.target.value,
                                    }))
                                }
                            >
                                {TRANSFER_TYPES.map((type) => (
                                    <option key={type} value={type}>
                                        {type}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className={labelClass}>
                                Effective Date <span className="text-red-500">*</span>
                            </label>

                            <input
                                type="date"
                                className={inputClass}
                                value={form.effectiveDate}
                                onChange={(e) =>
                                    setForm((prev) => ({
                                        ...prev,
                                        effectiveDate: e.target.value,
                                    }))
                                }
                                required
                            />
                            {form.transferType === "Promotion" && (
                                <p className="mt-1 text-xs text-gray-500">A promotion must change the designation or the job level.</p>
                            )}
                        </div>
                    </div>
                    )}
                    <div className="mt-6 border-t border-gray-200 pt-5">
                        <h3 className="mb-4 text-base font-semibold text-gray-900">
                            {correcting ? "Correct record" : "Destination Organization"}
                        </h3>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div>
                                <label className={labelClass}>Company *</label>
                                <select
                                    className={inputClass}
                                    value={form.company}
                                    onChange={(e) => {
                                        const company = e.target.value;
                                        setForm((prev) => ({
                                            ...prev,
                                            company,
                                            businessUnit: "",
                                            department: "",
                                            subDepartment: "",
                                            designation: "",
                                            jobLevel: "",
                                            location: "",
                                        }));
                                        setSelectedCompany(company);
                                    }}
                                    required
                                >
                                    <option value="">Select company</option>
                                    {companies.map((item) => (
                                        <option key={item._id} value={item._id}>
                                            {item.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Business Unit</label>
                                <select
                                    className={inputClass}
                                    value={form.businessUnit}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            businessUnit: e.target.value,
                                            department: "",
                                            subDepartment: "",
                                            designation: "",
                                        }))
                                    }
                                >
                                    <option value="">Select business unit</option>
                                    {businessUnits.map((item) => (
                                        <option key={item._id} value={item._id}>
                                            {item.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Department</label>
                                <select
                                    className={inputClass}
                                    value={form.department}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            department: e.target.value,
                                            subDepartment: "",
                                            designation: "",
                                        }))
                                    }
                                >
                                    <option value="">Select department</option>
                                    {departments
                                        .filter(
                                            (item) =>
                                                !form.businessUnit ||
                                                getId(item.businessUnit) === form.businessUnit
                                        )
                                        .filter((item) => !item.parentDepartment)
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {item.name}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Sub-Department</label>
                                <select
                                    className={inputClass}
                                    value={form.subDepartment}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            subDepartment: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">Select sub-department</option>
                                    {departments
                                        .filter(
                                            (item) =>
                                                getId(item.parentDepartment) === form.department
                                        )
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {item.name}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Designation</label>
                                <select
                                    className={inputClass}
                                    value={form.designation}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            designation: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">Select designation</option>
                                    {designations
                                        .filter(
                                            (item) =>
                                                !item.businessUnit ||
                                                getId(item.businessUnit) === form.businessUnit
                                        )
                                        .filter(
                                            (item) =>
                                                !item.department ||
                                                getId(item.department) === form.department
                                        )
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {item.name}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Job Level</label>
                                <select
                                    className={inputClass}
                                    value={form.jobLevel}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            jobLevel: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">Select job level</option>
                                    {jobLevels.map((item) => (
                                        <option key={item._id} value={item._id}>
                                            {item.name} ({item.code})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Location</label>
                                <select
                                    className={inputClass}
                                    value={form.location}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            location: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">Select location</option>
                                    {locations.map((item) => (
                                        <option key={item._id} value={item._id}>
                                            {item.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>
                    <div className="mt-6 border-t border-gray-200 pt-5">
                        <h3 className="mb-4 text-base font-semibold text-gray-900">
                            Destination Reporting Structure
                        </h3>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div>
                                <label className={labelClass}>Reporting Manager</label>
                                <select
                                    className={inputClass}
                                    value={form.reportingManager}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            reportingManager: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">No reporting manager</option>
                                    {employees
                                        .filter((item) => item._id !== form.employeeId)
                                        .filter((item) => managerIds.has(item._id))
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {getEmployeeName(item)} ({item.employeeId})
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Functional Manager</label>
                                <select
                                    className={inputClass}
                                    value={form.functionalManager}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            functionalManager: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">None</option>
                                    {employees
                                        .filter((item) => item._id !== form.employeeId)
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {getEmployeeName(item)} ({item.employeeId})
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Site Manager</label>
                                <select
                                    className={inputClass}
                                    value={form.siteManager}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            siteManager: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="">None</option>
                                    {employees
                                        .filter((item) => item._id !== form.employeeId)
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {getEmployeeName(item)} ({item.employeeId})
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className={labelClass}>Project Managers</label>
                                <select
                                    multiple
                                    className={`${inputClass} min-h-32`}
                                    value={form.projectManagers}
                                    onChange={(e) => {
                                        const values = Array.from(
                                            e.target.selectedOptions,
                                            (option) => option.value
                                        );
                                        setForm((prev) => ({
                                            ...prev,
                                            projectManagers: values,
                                        }));
                                    }}
                                >
                                    {employees
                                        .filter((item) => item._id !== form.employeeId)
                                        .map((item) => (
                                            <option key={item._id} value={item._id}>
                                                {getEmployeeName(item)} ({item.employeeId})
                                            </option>
                                        ))}
                                </select>
                                <p className="mt-1 text-xs text-gray-500">
                                    Hold Ctrl (Windows) to select multiple project managers.
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className="mt-6 border-t border-gray-200 pt-5">
                        <h3 className="mb-4 text-base font-semibold text-gray-900">
                            {correcting ? "Why" : "Transfer Details"}
                        </h3>

                        <div className="space-y-4">
                            <div>
                                <label className={labelClass}>
                                    {correcting ? "What was wrong" : "Reason for Transfer"} <span className="text-red-500">*</span>
                                </label>
                                <textarea
                                    className={inputClass}
                                    rows={3}
                                    maxLength={2000}
                                    value={form.reason}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            reason: e.target.value,
                                        }))
                                    }
                                    placeholder={
                                        correcting
                                            ? "e.g. Entered the wrong department at joining (at least 10 characters)"
                                            : "Explain why this employee transfer is required..."
                                    }
                                    required
                                />
                            </div>

                            {!correcting && (
                            <>
                            <div>
                                <label className={labelClass}>
                                    Backdated Transfer Reason
                                </label>
                                <textarea
                                    className={inputClass}
                                    rows={2}
                                    maxLength={2000}
                                    value={form.backdatedReason}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            backdatedReason: e.target.value,
                                        }))
                                    }
                                    placeholder="Required only if the effective date is in the past..."
                                />
                            </div>

                            <div>
                                <label className={labelClass}>Additional Notes</label>
                                <textarea
                                    className={inputClass}
                                    rows={3}
                                    maxLength={2000}
                                    value={form.notes}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            notes: e.target.value,
                                        }))
                                    }
                                    placeholder="Optional internal notes..."
                                />
                            </div>
                            </>
                            )}
                        </div>
                    </div>
                    <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-gray-200 pt-5">
                        <button
                            type="button"
                            onClick={() => setShowForm(false)}
                            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                            disabled={saving}
                        >
                            Cancel
                        </button>

                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {saving ? "Saving..." : correcting ? "Correct record" : "Save as Draft"}
                        </button>
                    </div>
                </form>

            )}
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                <div className="flex flex-col gap-2 border-b border-gray-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">
                            Transfer Records
                        </h2>
                        <p className="text-sm text-gray-500">
                            {pagination.total} total transfer records
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => loadTransfers(pagination.page)}
                        disabled={loading}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                        <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                        Refresh
                    </button>
                </div>

                {loading ? (
                    <div className="p-8 text-center text-sm text-gray-500">
                        Loading transfer records...
                    </div>
                ) : filteredTransfers.length === 0 ? (
                    <div className="p-8 text-center text-sm text-gray-500">
                        No transfer records found.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    {[
                                        "Transfer Number",
                                        "Employee",
                                        "Transfer Type",
                                        "Effective Date",
                                        "Status",
                                        "Action",
                                    ].map((heading) => (
                                        <th
                                            key={heading}
                                            className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500"
                                        >
                                            {heading}
                                        </th>
                                    ))}
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-gray-100">
                                {filteredTransfers.map((item) => (
                                    <tr key={item._id} className="hover:bg-gray-50">
                                        <td className="whitespace-nowrap px-4 py-4 text-sm font-medium text-gray-900">
                                            {item.transferNumber || "—"}
                                        </td>

                                        <td className="px-4 py-4">
                                            <p className="text-sm font-medium text-gray-900">
                                                {getEmployeeName(item.employee) || "Unknown"}
                                            </p>
                                            <p className="text-xs text-gray-500">
                                                {item.employee?.employeeId || "—"}
                                            </p>
                                        </td>

                                        <td className="px-4 py-4 text-sm text-gray-700">
                                            {item.transferType}
                                        </td>

                                        <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-700">
                                            {item.effectiveDate
                                                ? new Date(item.effectiveDate).toLocaleDateString("en-IN")
                                                : "—"}
                                        </td>

                                        <td className="whitespace-nowrap px-4 py-4">
                                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "Applied"
                                                    ? "bg-green-100 text-green-700"
                                                    : item.status === "Rejected"
                                                        ? "bg-red-100 text-red-700"
                                                        : item.status === "Pending"
                                                            ? "bg-yellow-100 text-yellow-700"
                                                            : "bg-gray-100 text-gray-700"
                                                }`}>
                                                {item.status}
                                            </span>
                                        </td>

                                        <td className="whitespace-nowrap px-4 py-4">
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    try {
                                                        setError("");
                                                        const transfer = await getEmployeeTransfer(item._id);
                                                        setSelectedTransfer(transfer);
                                                    } catch (err) {
                                                        setError(errMsg(err));
                                                    }
                                                }}
                                                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                                            >
                                                <Eye size={14} />
                                                View
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <div className="flex items-center justify-between border-t border-gray-200 px-5 py-3">
                    <p className="text-xs text-gray-500">
                        Page {pagination.page} of {Math.max(1, pagination.totalPages)}
                    </p>

                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={loading || pagination.page <= 1}
                            onClick={() => loadTransfers(pagination.page - 1)}
                            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-40"
                        >
                            Previous
                        </button>

                        <button
                            type="button"
                            disabled={loading || pagination.page >= pagination.totalPages}
                            onClick={() => loadTransfers(pagination.page + 1)}
                            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-40"
                        >
                            Next
                        </button>
                    </div>
                </div>
            </div>
            {selectedTransfer && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white shadow-xl">
                        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-5 py-4">
                            <div>
                                <h2 className="text-lg font-semibold text-gray-900">
                                    Transfer Details
                                </h2>
                                <p className="text-sm text-gray-500">
                                    {selectedTransfer.transferNumber}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => setSelectedTransfer(null)}
                                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-6 p-5">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                <div>
                                    <p className="text-xs text-gray-500">Employee</p>
                                    <p className="font-medium text-gray-900">
                                        {getEmployeeName(selectedTransfer.employee)}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500">Employee ID</p>
                                    <p className="font-medium text-gray-900">
                                        {selectedTransfer.employee?.employeeId || "—"}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500">Transfer Type</p>
                                    <p className="font-medium text-gray-900">
                                        {selectedTransfer.transferType}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500">Effective Date</p>
                                    <p className="font-medium text-gray-900">
                                        {selectedTransfer.effectiveDate
                                            ? new Date(selectedTransfer.effectiveDate).toLocaleDateString("en-IN")
                                            : "—"}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500">Status</p>
                                    <p className="font-medium text-gray-900">
                                        {selectedTransfer.status}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500">Requested By</p>
                                    <p className="font-medium text-gray-900">
                                        {selectedTransfer.requestedBy?.name || "—"}
                                    </p>
                                </div>
                            </div>

                            <div>
                                <h3 className="mb-2 font-semibold text-gray-900">
                                    Transfer Reason
                                </h3>
                                <p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                                    {selectedTransfer.reason || "No reason provided."}
                                </p>
                            </div>

                            <div>
                                <h3 className="mb-3 font-semibold text-gray-900">
                                    Assignment Changes
                                </h3>

                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {[
                                        ["Company", "company"],
                                        ["Business Unit", "businessUnit"],
                                        ["Department", "department"],
                                        ["Sub-Department", "subDepartment"],
                                        ["Designation", "designation"],
                                        ["Job Level", "jobLevel"],
                                        ["Location", "location"],
                                        ["Reporting Manager", "reportingManager"],
                                        ["Functional Manager", "functionalManager"],
                                        ["Site Manager", "siteManager"],
                                    ].map(([label, key]) => {
                                        const fromValue = selectedTransfer.from?.[key];
                                        const toValue = selectedTransfer.to?.[key];

                                        const getLabel = (value) => {
                                            if (!value) return "—";
                                            if (Array.isArray(value)) {
                                                return value.map((entry) =>
                                                    entry?.name || entry?.user?.name || entry?.employeeId || "—"
                                                ).join(", ") || "—";
                                            }
                                            if (typeof value === "object") {
                                                return value.name ||
                                                    value.user?.name ||
                                                    value.employeeId ||
                                                    "—";
                                            }
                                            return String(value);
                                        };

                                        return (
                                            <div
                                                key={key}
                                                className="rounded-lg border border-gray-200 p-3"
                                            >
                                                <p className="mb-2 text-xs font-semibold uppercase text-gray-500">
                                                    {label}
                                                </p>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div>
                                                        <p className="text-xs text-gray-400">From</p>
                                                        <p className="text-sm text-gray-700">
                                                            {getLabel(fromValue)}
                                                        </p>
                                                    </div>
                                                    <div>
                                                        <p className="text-xs text-gray-400">To</p>
                                                        <p className="text-sm font-medium text-gray-900">
                                                            {getLabel(toValue)}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-900">
                                    <History size={18} />
                                    Audit History
                                </h3>

                                {selectedTransfer.auditHistory?.length ? (
                                    <div className="space-y-3">
                                        {selectedTransfer.auditHistory.map((entry) => (
                                            <div
                                                key={entry._id}
                                                className="rounded-lg border border-gray-200 p-3"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="font-medium text-gray-900">
                                                        {entry.action}
                                                    </span>
                                                    <span className="text-xs text-gray-500">
                                                        {entry.performedAt
                                                            ? new Date(entry.performedAt).toLocaleString("en-IN")
                                                            : "—"}
                                                    </span>
                                                </div>

                                                <p className="mt-1 text-sm text-gray-600">
                                                    Performed by: {entry.performedBy?.name || "—"}
                                                </p>

                                                {entry.remarks && (
                                                    <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">
                                                        {entry.remarks}
                                                    </p>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-gray-500">
                                        No audit history available.
                                    </p>
                                )}
                            </div>
                        </div>

<div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-gray-200 bg-white px-5 py-4">

    {selectedTransfer.status === "Draft" && (
        <button
            type="button"
            disabled={actionLoading}
            onClick={() => handleTransferAction("submit")}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
            <Send size={16} />
            Submit for Approval
        </button>
    )}

    {selectedTransfer.status === "Pending" && (
        <>
            <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleTransferAction("approve")}
                className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
            >
                <CheckCircle size={16} />
                Approve
            </button>

            <button
                type="button"
                disabled={actionLoading}
                onClick={() => {
                    const reason = window.prompt(
                        "Enter rejection reason (minimum 5 characters):"
                    );

                    if (reason !== null) {
                        handleTransferAction("reject", "", reason);
                    }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
                <XCircle size={16} />
                Reject
            </button>
        </>
    )}

    {["Draft", "Pending"].includes(selectedTransfer.status) && (
        <button
            type="button"
            disabled={actionLoading}
            onClick={() => {
                if (window.confirm("Are you sure you want to cancel this transfer?")) {
                    handleTransferAction("cancel");
                }
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
            <Ban size={16} />
            Cancel Transfer
        </button>
    )}

    {selectedTransfer.status === "Approved" && (
        <button
            type="button"
            disabled={actionLoading}
            onClick={() => {
                if (window.confirm("Apply this approved transfer to the employee record?")) {
                    handleTransferAction("apply");
                }
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
        >
            <CheckCircle size={16} />
            Apply Transfer
        </button>
    )}

    <button
        type="button"
        onClick={() => setSelectedTransfer(null)}
        className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
    >
        Close
    </button>
</div>
                    </div>
                </div>
            )}
        </div>

    );
}
