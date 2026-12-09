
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
  listBusinessUnits,
  createBusinessUnit,
  updateBusinessUnit,
  updateBusinessUnitStatus,
} from "../services/businessUnitService";

import { listCompanies } from "../services/organizationService";
import { errMsg } from "../../../api";
import { scrollPage } from "../../../utils/scrollPage";

const emptyForm = {
  company: "",
  name: "",
  code: "",
  description: "",
};

export default function BusinessUnits() {
  const [companies, setCompanies] = useState([]);
  const [units, setUnits] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  // The add/edit form is hidden until the Add button or a row's Edit opens it.
  const [showForm, setShowForm] = useState(false);

  const [selectedCompany, setSelectedCompany] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadCompanies = async () => {
    try {
      const data = await listCompanies("active");
      const records = data.companies || [];
      setCompanies(records);

      if (records.length && !selectedCompany) {
        setSelectedCompany(records[0]._id);
        setForm((prev) => ({ ...prev, company: records[0]._id }));
      }
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const loadUnits = async () => {
    setLoading(true);
    setError("");

    try {
      const data = await listBusinessUnits(selectedCompany, statusFilter);
      setUnits(data);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCompanies();
  }, []);

  useEffect(() => {
    loadUnits();
  }, [selectedCompany, statusFilter]);

  const resetForm = () => {
    setForm({
      ...emptyForm,
      company: selectedCompany,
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

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!form.company || !form.name.trim()) {
      setError("Please select a company and enter a Business Unit name.");
      return;
    }

    setSaving(true);

    try {
      const payload = {
        company: form.company,
        name: form.name.trim(),
        code: form.code.trim(),
        description: form.description.trim(),
      };

      if (editingId) {
        await updateBusinessUnit(editingId, payload);
        setSuccess("Business Unit updated successfully.");
      } else {
        await createBusinessUnit(payload);
        setSuccess("Business Unit created successfully.");
      }

      closeForm();
      await loadUnits();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (unit) => {
    setShowForm(true);
    setEditingId(unit._id);
    setForm({
      company: unit.company?._id || unit.company || "",
      name: unit.name || "",
      code: unit.code || "",
      description: unit.description || "",
    });

    setSelectedCompany(unit.company?._id || unit.company || "");
    setError("");
    setSuccess("");
    scrollPage({ top: 0, behavior: "smooth" });
  };

  const handleStatus = async (unit) => {
    const action = unit.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this Business Unit?`)) {
      return;
    }

    setError("");
    setSuccess("");

    try {
      await updateBusinessUnitStatus(unit._id, !unit.isActive);
      setSuccess(`Business Unit ${action}d successfully.`);
      await loadUnits();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const filteredUnits = units.filter((unit) => {
    const term = search.toLowerCase();

    return (
      unit.name?.toLowerCase().includes(term) ||
      unit.code?.toLowerCase().includes(term) ||
      unit.description?.toLowerCase().includes(term)
    );
  });

  const inputClass =
    "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Business Units
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage business units within your company.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleForm}
          aria-expanded={showForm}
          aria-controls="business-unit-form"
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          {showForm ? <X size={17} /> : <Plus size={17} />}
          {showForm ? "Close" : "New Business Unit"}
        </button>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
          <button onClick={() => setError("")} type="button">
            <X size={17} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          {success}
          <button onClick={() => setSuccess("")} type="button">
            <X size={17} />
          </button>
        </div>
      )}

      {showForm && (
      <form
        id="business-unit-form"
        onSubmit={handleSubmit}
        className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
      >
        <div className="mb-5 flex items-center gap-2">
          <Building2 className="text-blue-600" size={20} />
          <h2 className="font-semibold text-gray-900">
            {editingId ? "Edit Business Unit" : "Create Business Unit"}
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
                setForm((prev) => ({
                  ...prev,
                  company: e.target.value,
                }));
                setSelectedCompany(e.target.value);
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
              Business Unit Name *
            </label>
            <input
              className={inputClass}
              name="name"
              value={form.name}
              onChange={handleChange}
              placeholder="e.g. Real Estate"
              maxLength={180}
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Business Unit Code
            </label>
            <input
              className={inputClass}
              name="code"
              value={form.code}
              onChange={handleChange}
              placeholder="e.g. RE"
              maxLength={30}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Description
            </label>
            <input
              className={inputClass}
              name="description"
              value={form.description}
              onChange={handleChange}
              placeholder="Enter a short description"
              maxLength={2000}
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={saving || !companies.length}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving
              ? "Saving..."
              : editingId
                ? "Update Business Unit"
                : "Create Business Unit"}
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
          <h2 className="font-semibold text-gray-900">
            Business Unit List
          </h2>

          <button
            type="button"
            onClick={loadUnits}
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
            <option value="">All Companies</option>
            {companies.map((company) => (
              <option key={company._id} value={company._id}>
                {company.name}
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

          <div className="relative">
            <Search
              size={17}
              className="absolute left-3 top-3 text-gray-400"
            />
            <input
              className={`${inputClass} pl-9`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search business units..."
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Loading business units...
          </div>
        ) : filteredUnits.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            No business units found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-3">Business Unit</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Company</th>
                  <th className="px-5 py-3">Head</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredUnits.map((unit) => (
                  <tr key={unit._id} className="hover:bg-gray-50">
                    <td className="px-5 py-4">
                      <p className="font-medium text-gray-900">
                        {unit.name}
                      </p>
                      {unit.description && (
                        <p className="mt-1 max-w-xs truncate text-xs text-gray-500">
                          {unit.description}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {unit.code || "—"}
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {unit.company?.name || "—"}
                    </td>
                    <td className="px-5 py-4 text-gray-600">
                      {unit.head?.name || "Not assigned"}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          unit.isActive
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {unit.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => handleEdit(unit)}
                          className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-100"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          title={unit.isActive ? "Deactivate" : "Activate"}
                          onClick={() => handleStatus(unit)}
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
