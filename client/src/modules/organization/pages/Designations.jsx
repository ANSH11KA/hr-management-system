
import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Pencil,
  Power,
  RefreshCw,
  X,
  Search,
  BriefcaseBusiness,
} from "lucide-react";

import {
  listDesignations,
  createDesignation,
  updateDesignation,
  updateDesignationStatus,
} from "../services/designationService";

import { listCompanies } from "../services/organizationService";
import { listBusinessUnits } from "../services/businessUnitService";
import { listDepartments } from "../services/departmentService";
import { listJobLevels } from "../services/jobLevelService";
import { errMsg } from "../../../api";

const emptyForm = {
  company: "",
  businessUnit: "",
  department: "",
  jobLevel: "",
  name: "",
  code: "",
  description: "",
};

export default function Designations() {
  const [companies, setCompanies] = useState([]);
  const [businessUnits, setBusinessUnits] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [jobLevels, setJobLevels] = useState([]);
  const [designations, setDesignations] = useState([]);

  const [selectedCompany, setSelectedCompany] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadCompanies = useCallback(async () => {
    const data = await listCompanies("active");
    const items = Array.isArray(data) ? data : data.companies || [];

    setCompanies(items);

    if (items.length > 0) {
      setSelectedCompany((current) => current || items[0]._id);
    }
  }, []);

  const loadLookups = useCallback(async (companyId) => {
    if (!companyId) {
      setBusinessUnits([]);
      setDepartments([]);
      setJobLevels([]);
      return;
    }

    const [units, deptList, levels] = await Promise.all([
      listBusinessUnits(companyId, "active"),
      listDepartments({
        company: companyId,
        status: "active",
      }),
      listJobLevels(companyId, "active"),
    ]);

    setBusinessUnits(units);
    setDepartments(deptList);
    setJobLevels(levels);
  }, []);

  const loadDesignations = useCallback(async () => {
    if (!selectedCompany) {
      setDesignations([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      const data = await listDesignations({
        company: selectedCompany,
        status: statusFilter,
      });

      setDesignations(data);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, statusFilter]);

  useEffect(() => {
    loadCompanies().catch((err) => setError(errMsg(err)));
  }, [loadCompanies]);

  useEffect(() => {
    loadLookups(selectedCompany).catch((err) => setError(errMsg(err)));
  }, [selectedCompany, loadLookups]);

  useEffect(() => {
    loadDesignations();
  }, [loadDesignations]);

  const resetForm = () => {
    setForm({
      ...emptyForm,
      company: selectedCompany,
    });
    setEditingId(null);
    setShowForm(false);
    setError("");
  };

  const handleEdit = (item) => {
    setForm({
      company: item.company?._id || selectedCompany,
      businessUnit: item.businessUnit?._id || "",
      department: item.department?._id || "",
      jobLevel: item.jobLevel?._id || "",
      name: item.name || "",
      code: item.code || "",
      description: item.description || "",
    });

    setEditingId(item._id);
    setShowForm(true);
    setError("");
    setSuccess("");
  };

  const handleCompanyChange = (companyId) => {
    setForm({
      ...emptyForm,
      company: companyId,
    });
  };

  const handleBusinessUnitChange = (businessUnitId) => {
    setForm({
      ...form,
      businessUnit: businessUnitId,
      department: "",
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!form.company || !form.name.trim()) {
      setError("Company and Designation Name are required.");
      return;
    }

    const payload = {
      company: form.company,
      businessUnit: form.businessUnit || null,
      department: form.department || null,
      jobLevel: form.jobLevel || null,
      name: form.name.trim(),
      code: form.code.trim().toUpperCase(),
      description: form.description.trim(),
    };

    try {
      setSaving(true);

      if (editingId) {
        await updateDesignation(editingId, payload);
        setSuccess("Designation updated successfully.");
      } else {
        await createDesignation(payload);
        setSuccess("Designation created successfully.");
      }

      setForm({
        ...emptyForm,
        company: selectedCompany,
      });
      setEditingId(null);
      setShowForm(false);

      await loadDesignations();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (item) => {
    const action = item.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this designation?`)) {
      return;
    }

    try {
      setError("");
      setSuccess("");

      await updateDesignationStatus(item._id, !item.isActive);

      setSuccess(`Designation ${action}d successfully.`);
      await loadDesignations();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const filteredDesignations = designations.filter((item) => {
    const term = search.toLowerCase();

    return (
      item.name?.toLowerCase().includes(term) ||
      item.code?.toLowerCase().includes(term) ||
      item.department?.name?.toLowerCase().includes(term) ||
      item.businessUnit?.name?.toLowerCase().includes(term) ||
      item.jobLevel?.name?.toLowerCase().includes(term)
    );
  });

  const availableDepartments = departments.filter(
    (department) =>
      !form.businessUnit ||
      department.businessUnit?._id === form.businessUnit ||
      department.businessUnit === form.businessUnit
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Designations
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage job titles and connect them to organizational levels.
          </p>
        </div>

        {/* Opens an empty form, or closes the open one (resetForm hides it). */}
        <button
          onClick={() => {
            if (showForm) {
              resetForm();
              return;
            }
            resetForm();
            setForm({ ...emptyForm, company: selectedCompany });
            setShowForm(true);
          }}
          disabled={!showForm && !selectedCompany}
          aria-expanded={showForm}
          aria-controls="designation-form"
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {showForm ? <X size={17} /> : <Plus size={17} />}
          {showForm ? "Close" : "Add Designation"}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          {success}
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Company
          </label>
          <select
            value={selectedCompany}
            onChange={(e) => setSelectedCompany(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            {companies.map((company) => (
              <option key={company._id} value={company._id}>
                {company.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Search
          </label>
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search designation..."
              className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </div>
      </div>

      {showForm && (
        <form
          id="designation-form"
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-gray-200 bg-white p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">
              {editingId ? "Edit Designation" : "Create Designation"}
            </h2>

            <button type="button" onClick={resetForm}>
              <X size={19} className="text-gray-500" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">
                Company *
              </label>
              <select
                required
                value={form.company}
                onChange={(e) => handleCompanyChange(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">Select company</option>
                {companies.map((company) => (
                  <option key={company._id} value={company._id}>
                    {company.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Designation Name *
              </label>
              <input
                required
                maxLength={180}
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value })
                }
                placeholder="e.g. Software Developer"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Code
              </label>
              <input
                maxLength={30}
                value={form.code}
                onChange={(e) =>
                  setForm({ ...form, code: e.target.value.toUpperCase() })
                }
                placeholder="e.g. SDE"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Business Unit
              </label>
              <select
                value={form.businessUnit}
                onChange={(e) => handleBusinessUnitChange(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">Company-wide</option>
                {businessUnits.map((unit) => (
                  <option key={unit._id} value={unit._id}>
                    {unit.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Department
              </label>
              <select
                value={form.department}
                onChange={(e) =>
                  setForm({ ...form, department: e.target.value })
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">No specific department</option>
                {availableDepartments.map((department) => (
                  <option key={department._id} value={department._id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Job Level
              </label>
              <select
                value={form.jobLevel}
                onChange={(e) =>
                  setForm({ ...form, jobLevel: e.target.value })
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">Select job level (optional)</option>
                {jobLevels.map((level) => (
                  <option key={level._id} value={level._id}>
                    {level.code} - {level.name} (Rank {level.rank})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-sm font-medium">
                Description
              </label>
              <textarea
                rows={3}
                maxLength={2000}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Describe this designation..."
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : editingId
                  ? "Update Designation"
                  : "Create Designation"}
            </button>

            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-5 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <div className="flex items-center gap-2 font-semibold text-gray-800">
            <BriefcaseBusiness size={18} />
            Designation List
            <span className="text-sm font-normal text-gray-500">
              ({filteredDesignations.length})
            </span>
          </div>

          <button
            onClick={loadDesignations}
            className="rounded-lg border border-gray-300 p-2 hover:bg-gray-50"
            title="Refresh"
          >
            <RefreshCw size={16} />
          </button>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Loading designations...
          </p>
        ) : filteredDesignations.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            No designations found. Add your first designation.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Designation</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Business Unit</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Job Level</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredDesignations.map((item) => (
                  <tr key={item._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">
                      {item.name}
                    </td>
                    <td className="px-4 py-3">{item.code || "—"}</td>
                    <td className="px-4 py-3">
                      {item.businessUnit?.name || "Company-wide"}
                    </td>
                    <td className="px-4 py-3">
                      {item.department?.name || "—"}
                    </td>
                    <td className="px-4 py-3">
                      {item.jobLevel
                        ? `${item.jobLevel.code} - ${item.jobLevel.name}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          item.isActive
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {item.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => handleEdit(item)}
                          className="rounded-lg border border-gray-300 p-2 hover:bg-gray-100"
                          title="Edit"
                        >
                          <Pencil size={15} />
                        </button>

                        <button
                          onClick={() => handleStatus(item)}
                          className="rounded-lg border border-gray-300 p-2 hover:bg-gray-100"
                          title={item.isActive ? "Deactivate" : "Activate"}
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
