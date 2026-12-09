
import { useEffect, useState } from "react";
import {
  Plus,
  Pencil,
  Power,
  RefreshCw,
  X,
  Building2,
  Search,
} from "lucide-react";

import {
  listDepartments,
  createDepartment,
  updateDepartment,
  updateDepartmentStatus,
} from "../services/departmentService";

import { listCompanies } from "../services/organizationService";
import { listBusinessUnits } from "../services/businessUnitService";
import { errMsg } from "../../../api";
import { scrollPage } from "../../../utils/scrollPage";

const emptyForm = {
  company: "",
  businessUnit: "",
  parentDepartment: "",
  name: "",
  code: "",
  description: "",
};

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

export default function Departments() {
  const [companies, setCompanies] = useState([]);
  const [businessUnits, setBusinessUnits] = useState([]);
  const [departments, setDepartments] = useState([]);

  const [selectedCompany, setSelectedCompany] = useState("");
  const [selectedBU, setSelectedBU] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  // The add/edit form is hidden until the Add button or a row's Edit opens it.
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadCompanies = async () => {
    try {
      const data = await listCompanies("active");
      const records = data.companies || [];
      setCompanies(records);

      if (records.length) {
        setSelectedCompany(records[0]._id);
      }
    } catch (err) {
      setError(errMsg(err));
    }
  };

  useEffect(() => {
    loadCompanies();
  }, []);

  useEffect(() => {
    const loadUnits = async () => {
      setBusinessUnits([]);
      setSelectedBU("");

      if (!selectedCompany) return;

      try {
        const records = await listBusinessUnits(selectedCompany, "active");
        setBusinessUnits(records);

        if (records.length) {
          setSelectedBU(records[0]._id);
        }
      } catch (err) {
        setError(errMsg(err));
      }
    };

    loadUnits();
  }, [selectedCompany]);

  const loadDepartments = async () => {
    if (!selectedBU) {
      setDepartments([]);
      return;
    }

    setLoading(true);

    try {
      const records = await listDepartments({
        company: selectedCompany,
        businessUnit: selectedBU,
        status: statusFilter,
      });

      setDepartments(records);
      setError("");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDepartments();
  }, [selectedCompany, selectedBU, statusFilter]);

  const resetForm = () => {
    setForm({
      ...emptyForm,
      company: selectedCompany,
      businessUnit: selectedBU,
    });
    setEditingId(null);
  };

  const closeForm = () => {
    resetForm();
    setShowForm(false);
  };

  // The Add button opens an empty form, or closes the open one.
  const toggleForm = () => {
    if (showForm) {
      closeForm();
      return;
    }
    resetForm();
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!form.company || !form.businessUnit || !form.name.trim()) {
      setError("Company, Business Unit and Department Name are required.");
      return;
    }

    setSaving(true);

    try {
      const payload = {
        company: form.company,
        businessUnit: form.businessUnit,
        parentDepartment: form.parentDepartment || null,
        name: form.name.trim(),
        code: form.code.trim(),
        description: form.description.trim(),
      };

      if (editingId) {
        await updateDepartment(editingId, payload);
        setSuccess("Department updated successfully.");
      } else {
        await createDepartment(payload);
        setSuccess(
          payload.parentDepartment
            ? "Sub-Department created successfully."
            : "Department created successfully."
        );
      }

      closeForm();
      await loadDepartments();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (department) => {
    setShowForm(true);
    setEditingId(department._id);

    const companyId =
      department.company?._id || department.company || "";
    const businessUnitId =
      department.businessUnit?._id || department.businessUnit || "";

    setSelectedCompany(companyId);
    setSelectedBU(businessUnitId);

    setForm({
      company: companyId,
      businessUnit: businessUnitId,
      parentDepartment:
        department.parentDepartment?._id ||
        department.parentDepartment ||
        "",
      name: department.name || "",
      code: department.code || "",
      description: department.description || "",
    });

    setError("");
    setSuccess("");
    scrollPage({ top: 0, behavior: "smooth" });
  };

  const handleStatus = async (department) => {
    const action = department.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this department?`)) {
      return;
    }

    try {
      setError("");
      setSuccess("");

      await updateDepartmentStatus(department._id, !department.isActive);

      setSuccess(`Department ${action}d successfully.`);
      await loadDepartments();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const parentOptions = departments.filter(
    (department) =>
      !department.parentDepartment &&
      department.isActive &&
      department._id !== editingId
  );

  const filteredDepartments = departments.filter((department) => {
    const term = search.toLowerCase();

    return (
      department.name?.toLowerCase().includes(term) ||
      department.code?.toLowerCase().includes(term) ||
      department.description?.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Departments & Sub-Departments
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Organize departments under each business unit.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleForm}
          aria-expanded={showForm}
          aria-controls="department-form"
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          {showForm ? <X size={17} /> : <Plus size={17} />}
          {showForm ? "Close" : "New Department"}
        </button>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
          <button type="button" onClick={() => setError("")}>
            <X size={17} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          {success}
          <button type="button" onClick={() => setSuccess("")}>
            <X size={17} />
          </button>
        </div>
      )}

      {showForm && (
      <form
        id="department-form"
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Building2 size={20} className="text-blue-600" />
          <h2 className="font-semibold text-gray-900">
            {editingId ? "Edit Department" : "Create Department"}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Company *
            </label>
            <select
              className={inputClass}
              value={form.company}
              onChange={(e) => {
                const value = e.target.value;
                setForm({
                  ...emptyForm,
                  company: value,
                });
                setSelectedCompany(value);
                setEditingId(null);
              }}
              required
            >
              <option value="">Select Company</option>
              {companies.map((company) => (
                <option key={company._id} value={company._id}>
                  {company.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Business Unit *
            </label>
            <select
              className={inputClass}
              value={form.businessUnit}
              onChange={(e) => {
                const value = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  businessUnit: value,
                  parentDepartment: "",
                }));
                setSelectedBU(value);
                setEditingId(null);
              }}
              required
            >
              <option value="">Select Business Unit</option>
              {businessUnits.map((unit) => (
                <option key={unit._id} value={unit._id}>
                  {unit.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Department Type
            </label>
            <select
              className={inputClass}
              value={form.parentDepartment}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  parentDepartment: e.target.value,
                }))
              }
            >
              <option value="">Main Department</option>
              {parentOptions.map((department) => (
                <option key={department._id} value={department._id}>
                  Sub-Department of {department.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">
              Select a parent to create a Sub-Department.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Department Name *
            </label>
            <input
              className={inputClass}
              value={form.name}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, name: e.target.value }))
              }
              placeholder="e.g. Human Resources"
              maxLength={180}
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Department Code
            </label>
            <input
              className={inputClass}
              value={form.code}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, code: e.target.value }))
              }
              placeholder="e.g. HR"
              maxLength={30}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Description
            </label>
            <input
              className={inputClass}
              value={form.description}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Enter a short description"
              maxLength={2000}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="submit"
            disabled={saving || !businessUnits.length}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving
              ? "Saving..."
              : editingId
                ? "Update Department"
                : "Create Department"}
          </button>

          <button
            type="button"
            onClick={closeForm}
            className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </form>
      )}

      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900">Department List</h2>

          <button
            type="button"
            onClick={loadDepartments}
            className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 p-5 md:grid-cols-3">
          <select
            className={inputClass}
            value={selectedCompany}
            onChange={(e) => setSelectedCompany(e.target.value)}
          >
            <option value="">Select Company</option>
            {companies.map((company) => (
              <option key={company._id} value={company._id}>
                {company.name}
              </option>
            ))}
          </select>

          <select
            className={inputClass}
            value={selectedBU}
            onChange={(e) => setSelectedBU(e.target.value)}
          >
            <option value="">Select Business Unit</option>
            {businessUnits.map((unit) => (
              <option key={unit._id} value={unit._id}>
                {unit.name}
              </option>
            ))}
          </select>

          <select
            className={inputClass}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

          <div className="relative md:col-span-3">
            <Search
              size={17}
              className="absolute left-3 top-3 text-gray-400"
            />
            <input
              className={`${inputClass} pl-9`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search departments..."
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Loading departments...
          </div>
        ) : filteredDepartments.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            No departments found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Parent Department</th>
                  <th className="px-5 py-3">Business Unit</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredDepartments.map((department) => (
                  <tr key={department._id} className="hover:bg-gray-50">
                    <td className="px-5 py-4">
                      <p className="font-medium text-gray-900">
                        {department.name}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {department.parentDepartment
                          ? "Sub-Department"
                          : "Main Department"}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {department.code || "—"}
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {department.parentDepartment?.name || "—"}
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {department.businessUnit?.name || "—"}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          department.isActive
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {department.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => handleEdit(department)}
                          className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-100"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          title={department.isActive ? "Deactivate" : "Activate"}
                          onClick={() => handleStatus(department)}
                          className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-100"
                        >
                          <Power size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
