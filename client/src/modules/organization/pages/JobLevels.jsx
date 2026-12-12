
import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Pencil,
  Power,
  RefreshCw,
  X,
  Search,
  Layers3,
} from "lucide-react";

import {
  listJobLevels,
  createJobLevel,
  updateJobLevel,
  updateJobLevelStatus,
} from "../services/jobLevelService";

import { listCompanies } from "../services/organizationService";
import { errMsg } from "../../../api";

const emptyForm = {
  company: "",
  code: "",
  name: "",
  rank: "",
  description: "",
};

export default function JobLevels() {
  const [companies, setCompanies] = useState([]);
  const [jobLevels, setJobLevels] = useState([]);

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

  const loadJobLevels = useCallback(async () => {
    if (!selectedCompany) {
      setJobLevels([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const data = await listJobLevels(selectedCompany, statusFilter);
      setJobLevels(data);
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
    loadJobLevels();
  }, [loadJobLevels]);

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
      code: item.code || "",
      name: item.name || "",
      rank: String(item.rank || ""),
      description: item.description || "",
    });

    setEditingId(item._id);
    setShowForm(true);
    setError("");
    setSuccess("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!form.company) {
      setError("Please select a company.");
      return;
    }

    const payload = {
      ...form,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      rank: Number(form.rank),
      description: form.description.trim(),
    };

    try {
      setSaving(true);

      if (editingId) {
        await updateJobLevel(editingId, payload);
        setSuccess("Job Level updated successfully.");
      } else {
        await createJobLevel(payload);
        setSuccess("Job Level created successfully.");
      }

      setForm({ ...emptyForm, company: selectedCompany });
      setEditingId(null);
      setShowForm(false);

      await loadJobLevels();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (item) => {
    const action = item.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this Job Level?`)) {
      return;
    }

    try {
      setError("");
      setSuccess("");

      await updateJobLevelStatus(item._id, !item.isActive);

      setSuccess(`Job Level ${action}d successfully.`);
      await loadJobLevels();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const filteredLevels = jobLevels.filter((item) => {
    const term = search.toLowerCase();

    return (
      item.name?.toLowerCase().includes(term) ||
      item.code?.toLowerCase().includes(term) ||
      String(item.rank).includes(term)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Job Levels
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Define the company's career hierarchy and job grades.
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
            setShowForm(true);
            setForm({ ...emptyForm, company: selectedCompany });
          }}
          disabled={!showForm && !selectedCompany}
          aria-expanded={showForm}
          aria-controls="job-level-form"
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {showForm ? <X size={17} /> : <Plus size={17} />}
          {showForm ? "Close" : "Add Job Level"}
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
              placeholder="Search name, code or rank"
              className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </div>
      </div>

      {showForm && (
        <form
          id="job-level-form"
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-gray-200 bg-white p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">
              {editingId ? "Edit Job Level" : "Create Job Level"}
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
                onChange={(e) =>
                  setForm({ ...form, company: e.target.value })
                }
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
                Job Level Name *
              </label>
              <input
                required
                maxLength={180}
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value })
                }
                placeholder="e.g. Senior Level"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Code *
              </label>
              <input
                required
                maxLength={30}
                value={form.code}
                onChange={(e) =>
                  setForm({ ...form, code: e.target.value.toUpperCase() })
                }
                placeholder="e.g. L3"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Rank *
              </label>
              <input
                required
                type="number"
                min="1"
                step="1"
                value={form.rank}
                onChange={(e) =>
                  setForm({ ...form, rank: e.target.value })
                }
                placeholder="e.g. 3"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-xs text-gray-500">
                Lower rank number represents a lower level in the hierarchy.
              </p>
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
                placeholder="Describe this job level..."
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
                  ? "Update Job Level"
                  : "Create Job Level"}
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
            <Layers3 size={18} />
            Job Level List
            <span className="text-sm font-normal text-gray-500">
              ({filteredLevels.length})
            </span>
          </div>

          <button
            onClick={loadJobLevels}
            className="rounded-lg border border-gray-300 p-2 hover:bg-gray-50"
            title="Refresh"
          >
            <RefreshCw size={16} />
          </button>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Loading job levels...
          </p>
        ) : filteredLevels.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            No job levels found. Add your first job level.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Job Level</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredLevels.map((item) => (
                  <tr key={item._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-semibold">
                      {item.rank}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {item.code}
                    </td>
                    <td className="px-4 py-3">{item.name}</td>
                    <td className="max-w-xs truncate px-4 py-3 text-gray-500">
                      {item.description || "—"}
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
