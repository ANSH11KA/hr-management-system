
import { useEffect, useState } from "react";
import {
  Building2,
  Plus,
  Pencil,
  Power,
  RefreshCw,
  Save,
  X,
  Search,
  MapPin,
  Mail,
  Phone,
  Globe,
} from "lucide-react";

import {
  listCompanies,
  createCompany,
  updateCompany,
  updateCompanyStatus,
} from "../services/organizationService";

import { errMsg } from "../../../api";

const emptyForm = {
  name: "",
  legalName: "",
  code: "",
  industry: "",
  registrationNumber: "",
  contactEmail: "",
  phone: "",
  website: "",
  logo: "",
  timezone: "Asia/Kolkata",
  currency: "INR",
  workingDays: [1, 2, 3, 4, 5, 6],
  address: {
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    country: "India",
  },
};

const DAYS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const labelClass = "mb-1.5 block text-sm font-medium text-gray-700";

export default function CompanyProfile() {
  const [companies, setCompanies] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadCompanies = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await listCompanies(statusFilter);
      setCompanies(response.companies || []);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCompanies();
  }, [statusFilter]);

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const updateAddress = (field, value) => {
    setForm((prev) => ({
      ...prev,
      address: {
        ...prev.address,
        [field]: value,
      },
    }));
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
  };

  const startEdit = (company) => {
    setForm({
      ...emptyForm,
      ...company,
      workingDays: company.workingDays || emptyForm.workingDays,
      address: {
        ...emptyForm.address,
        ...company.address,
      },
    });

    setEditingId(company._id);
    setShowForm(true);
    setError("");
    setSuccess("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      if (editingId) {
        await updateCompany(editingId, form);
        setSuccess("Company updated successfully.");
      } else {
        await createCompany(form);
        setSuccess("Company created successfully.");
      }

      resetForm();
      await loadCompanies();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (company) => {
    const action = company.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this company?`)) {
      return;
    }

    try {
      setActionLoading(company._id);
      setError("");
      setSuccess("");

      await updateCompanyStatus(company._id, !company.isActive);

      setSuccess(`Company ${action}d successfully.`);
      await loadCompanies();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setActionLoading("");
    }
  };

  const filteredCompanies = companies.filter((company) =>
    [
      company.name,
      company.code,
      company.industry,
      company.contactEmail,
    ]
      .filter(Boolean)
      .some((value) =>
        value.toLowerCase().includes(search.toLowerCase())
      )
  );

  const field = (label, name, placeholder = "", type = "text") => (
    <div>
      <label className={labelClass}>{label}</label>
      <input
        type={type}
        className={inputClass}
        placeholder={placeholder}
        value={form[name] || ""}
        onChange={(e) => updateField(name, e.target.value)}
      />
    </div>
  );

  const addressField = (label, name, placeholder = "") => (
    <div>
      <label className={labelClass}>{label}</label>
      <input
        className={inputClass}
        placeholder={placeholder}
        value={form.address[name] || ""}
        onChange={(e) => updateAddress(name, e.target.value)}
      />
    </div>
  );

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-6 w-6 text-blue-600" />
            <h1 className="text-2xl font-bold text-gray-800">
              Company Profile
            </h1>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Manage company information, contact details and working settings.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={loadCompanies}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>

          <button
            onClick={() => {
              resetForm();
              setError("");
              setSuccess("");
              setShowForm(true);
            }}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add Company
          </button>
        </div>
      </div>

      {/* MESSAGES */}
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

      {/* COMPANY FORM */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b pb-4">
            <h2 className="text-lg font-semibold text-gray-800">
              {editingId ? "Edit Company" : "Create Company"}
            </h2>

            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <section>
            <h3 className="mb-4 font-semibold text-gray-700">
              Basic Information
            </h3>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {field("Company Name *", "name", "Enter company name")}
              {field("Legal Name", "legalName", "Registered legal name")}
              {field("Company Code", "code", "Example: NBC")}
              {field("Industry", "industry", "Example: Real Estate / IT")}
              {field("Registration Number", "registrationNumber")}
              {field("Logo URL", "logo", "https://example.com/logo.png")}
            </div>
          </section>

          <section>
            <h3 className="mb-4 font-semibold text-gray-700">
              Contact Information
            </h3>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {field("Contact Email", "contactEmail", "company@example.com", "email")}
              {field("Phone", "phone", "Company contact number", "tel")}
              {field("Website", "website", "www.example.com")}
            </div>
          </section>

          <section>
            <h3 className="mb-4 font-semibold text-gray-700">
              Registered Address
            </h3>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {addressField("Address Line 1", "addressLine1")}
              {addressField("Address Line 2", "addressLine2")}
              {addressField("City", "city")}
              {addressField("State", "state")}
              {addressField("Postal Code", "postalCode")}
              {addressField("Country", "country")}
            </div>
          </section>

          <section>
            <h3 className="mb-4 font-semibold text-gray-700">
              Organization Settings
            </h3>

            <div className="grid gap-4 md:grid-cols-2">
              {field("Timezone", "timezone", "Asia/Kolkata")}
              {field("Currency", "currency", "INR")}
            </div>

            <div className="mt-5">
              <label className={labelClass}>Working Days</label>

              <div className="flex flex-wrap gap-3">
                {DAYS.map((day) => (
                  <label
                    key={day.value}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={form.workingDays.includes(day.value)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...form.workingDays, day.value]
                          : form.workingDays.filter(
                              (value) => value !== day.value
                            );

                        updateField(
                          "workingDays",
                          next.sort((a, b) => a - b)
                        );
                      }}
                      className="accent-blue-600"
                    />
                    {day.label}
                  </label>
                ))}
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-3 border-t pt-4">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : editingId ? "Update Company" : "Create Company"}
            </button>
          </div>
        </form>
      )}

      {/* FILTERS */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
          <input
            className={`${inputClass} pl-9`}
            placeholder="Search companies..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className={inputClass + " md:w-48"}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Companies</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* COMPANY LIST */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-200 px-5 py-4">
          <h2 className="font-semibold text-gray-800">
            Companies ({filteredCompanies.length})
          </h2>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Loading companies...
          </div>
        ) : filteredCompanies.length === 0 ? (
          <div className="p-10 text-center">
            <Building2 className="mx-auto mb-3 h-10 w-10 text-gray-300" />
            <p className="font-medium text-gray-700">
              No companies found
            </p>
            <p className="mt-1 text-sm text-gray-500">
              Create your first company to start setting up your organization.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-3">Company</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Industry</th>
                  <th className="px-5 py-3">Contact</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredCompanies.map((company) => (
                  <tr key={company._id} className="hover:bg-gray-50">
                    <td className="px-5 py-4">
                      <div className="font-medium text-gray-800">
                        {company.name}
                      </div>
                      <div className="text-xs text-gray-500">
                        {company.legalName || "—"}
                      </div>
                    </td>

                    <td className="px-5 py-4">{company.code || "—"}</td>
                    <td className="px-5 py-4">{company.industry || "—"}</td>

                    <td className="px-5 py-4">
                      <div>{company.contactEmail || "—"}</div>
                      <div className="text-xs text-gray-500">
                        {company.phone || ""}
                      </div>
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-medium ${
                          company.isActive
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {company.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => startEdit(company)}
                          title="Edit company"
                          className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>

                        <button
                          onClick={() => handleStatus(company)}
                          disabled={actionLoading === company._id}
                          title={company.isActive ? "Deactivate" : "Activate"}
                          className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                        >
                          <Power className="h-4 w-4" />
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
