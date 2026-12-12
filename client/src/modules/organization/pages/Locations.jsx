
import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Power,
  RefreshCw,
  X,
  Search,
  MapPin,
} from "lucide-react";

import {
  LOCATION_TYPES,
  listLocations,
  createLocation,
  updateLocation,
  updateLocationStatus,
} from "../services/locationService";

import { listCompanies } from "../services/organizationService";
import { listBusinessUnits } from "../services/businessUnitService";
import { errMsg } from "../../../api";
import AddressFields from "../../../components/form/AddressFields";
import {
  LOCATION_ADDRESS_KEYS,
  storedKey,
  toAddressValue,
} from "../../../components/form/addressMapping";

const EMPTY_FORM = {
  company: "",
  businessUnit: "",
  name: "",
  code: "",
  type: "Other",
  addressLine1: "",
  addressLine2: "",
  city: "",
  district: "",
  locality: "",
  state: "",
  postalCode: "",
  country: "India",
  latitude: "",
  longitude: "",
  contactPerson: "",
  phone: "",
};

const getId = (value) =>
  typeof value === "object" && value !== null ? value._id : value || "";

export default function Locations() {
  const [companies, setCompanies] = useState([]);
  const [businessUnits, setBusinessUnits] = useState([]);
  const [locations, setLocations] = useState([]);

  const [selectedCompany, setSelectedCompany] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadCompanies = async () => {
    const data = await listCompanies("active");
    const items = Array.isArray(data) ? data : data.companies || [];

    setCompanies(items);

    if (!selectedCompany && items.length) {
      setSelectedCompany(items[0]._id);
    }
  };

  const loadLookups = async (companyId) => {
    if (!companyId) {
      setBusinessUnits([]);
      return;
    }

    const units = await listBusinessUnits(companyId, "active");
    setBusinessUnits(units);
  };

  const loadLocations = async (companyId = selectedCompany) => {
    if (!companyId) {
      setLocations([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const data = await listLocations({
        company: companyId,
        status: statusFilter,
        type: typeFilter === "all" ? "" : typeFilter,
      });
      setLocations(data);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCompanies().catch((err) => setError(errMsg(err)));
  }, []);

  useEffect(() => {
    if (selectedCompany) {
      loadLookups(selectedCompany).catch((err) => setError(errMsg(err)));
      loadLocations(selectedCompany);
    }
  }, [selectedCompany, statusFilter, typeFilter]);

  const filteredLocations = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return locations;

    return locations.filter((item) =>
      [
        item.name,
        item.code,
        item.type,
        item.businessUnit?.name,
        item.address?.city,
        item.address?.state,
        item.phone,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    );
  }, [locations, search]);

  const resetForm = () => {
    setForm({ ...EMPTY_FORM, company: selectedCompany });
    setEditingId(null);
    setError("");
  };

  const openCreateForm = () => {
    resetForm();
    setMessage("");
    setShowForm(true);
  };

  // The Add button opens an empty form, or closes the open one (as Cancel).
  const toggleForm = () => {
    if (showForm) {
      setShowForm(false);
      resetForm();
      return;
    }
    openCreateForm();
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleCompanyChange = (event) => {
    const companyId = event.target.value;

    setForm((prev) => ({
      ...EMPTY_FORM,
      company: companyId,
    }));

    loadLookups(companyId).catch((err) => setError(errMsg(err)));
  };

  const handleEdit = (item) => {
    setEditingId(item._id);
    setError("");
    setMessage("");

    setForm({
      company: getId(item.company),
      businessUnit: getId(item.businessUnit),
      name: item.name || "",
      code: item.code || "",
      type: item.type || "Other",
      addressLine1: item.address?.addressLine1 || "",
      addressLine2: item.address?.addressLine2 || "",
      city: item.address?.city || "",
      district: item.address?.district || "",
      locality: item.address?.locality || "",
      state: item.address?.state || "",
      postalCode: item.address?.postalCode || "",
      country: item.address?.country || "India",
      latitude: item.coordinates?.latitude ?? "",
      longitude: item.coordinates?.longitude ?? "",
      contactPerson: getId(item.contactPerson),
      phone: item.phone || "",
    });

    setShowForm(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!form.company || !form.name.trim()) {
      setError("Company and location name are required.");
      return;
    }

    const payload = {
      company: form.company,
      businessUnit: form.businessUnit || null,
      name: form.name.trim(),
      code: form.code.trim(),
      type: form.type,
      address: {
        addressLine1: form.addressLine1,
        addressLine2: form.addressLine2,
        city: form.city,
        district: form.district,
        locality: form.locality,
        state: form.state,
        postalCode: form.postalCode,
        country: form.country,
      },
      coordinates: {
        latitude: form.latitude === "" ? null : Number(form.latitude),
        longitude: form.longitude === "" ? null : Number(form.longitude),
      },
      contactPerson: form.contactPerson || null,
      phone: form.phone,
    };

    try {
      setSaving(true);

      if (editingId) {
        await updateLocation(editingId, payload);
        setMessage("Location updated successfully.");
      } else {
        await createLocation(payload);
        setMessage("Location created successfully.");
      }

      setShowForm(false);
      resetForm();
      await loadLocations(form.company);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (item) => {
    const action = item.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this location?`)) {
      return;
    }

    try {
      setError("");
      setMessage("");

      await updateLocationStatus(item._id, !item.isActive);

      setMessage(
        item.isActive
          ? "Location deactivated successfully."
          : "Location activated successfully."
      );

      await loadLocations();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const inputClass =
    "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  const labelClass = "mb-1 block text-sm font-medium text-gray-700";

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Locations</h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage company offices, branches, project sites and remote locations.
          </p>
        </div>

        <button
          onClick={toggleForm}
          aria-expanded={showForm}
          aria-controls="location-form"
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          {showForm ? <X size={17} /> : <Plus size={17} />}
          {showForm ? "Close" : "Add Location"}
        </button>
      </div>

      {error && !showForm && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {message && (
        <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700">
          {message}
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 md:grid-cols-4">
        <div>
          <label className={labelClass}>Company</label>
          <select
            className={inputClass}
            value={selectedCompany}
            onChange={(e) => setSelectedCompany(e.target.value)}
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
          <label className={labelClass}>Location Type</label>
          <select
            className={inputClass}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="all">All types</option>
            {LOCATION_TYPES.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass}>Status</label>
          <select
            className={inputClass}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div>
          <label className={labelClass}>Search</label>
          <div className="relative">
            <Search
              size={17}
              className="absolute left-3 top-2.5 text-gray-400"
            />
            <input
              className={`${inputClass} pl-9`}
              placeholder="Search locations..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {showForm && (
        <form
          id="location-form"
          onSubmit={handleSubmit}
          className="space-y-5 rounded-xl border border-gray-200 bg-white p-4 md:p-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">
              {editingId ? "Edit Location" : "Add New Location"}
            </h2>

            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
            >
              <X size={19} />
            </button>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className={labelClass}>Company *</label>
              <select
                name="company"
                required
                className={inputClass}
                value={form.company}
                onChange={handleCompanyChange}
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
              <label className={labelClass}>Business Unit</label>
              <select
                name="businessUnit"
                className={inputClass}
                value={form.businessUnit}
                onChange={handleChange}
              >
                <option value="">Company-wide location</option>
                {businessUnits.map((unit) => (
                  <option key={unit._id} value={unit._id}>
                    {unit.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Location Type *</label>
              <select
                name="type"
                required
                className={inputClass}
                value={form.type}
                onChange={handleChange}
              >
                {LOCATION_TYPES.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Location Name *</label>
              <input
                name="name"
                required
                maxLength={180}
                className={inputClass}
                value={form.name}
                onChange={handleChange}
                placeholder="e.g. Head Office - Noida"
              />
            </div>

            <div>
              <label className={labelClass}>Location Code</label>
              <input
                name="code"
                maxLength={30}
                className={inputClass}
                value={form.code}
                onChange={handleChange}
                placeholder="e.g. HO-NOI"
              />
            </div>

            <div>
              <label className={labelClass}>Contact Phone</label>
              <input
                name="phone"
                maxLength={30}
                className={inputClass}
                value={form.phone}
                onChange={handleChange}
                placeholder="Contact number"
              />
            </div>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-gray-800">Address</h3>
            <AddressFields
              key={editingId || "new"}
              idPrefix="location-address"
              optional
              lineMaxLength={250}
              value={toAddressValue(form, LOCATION_ADDRESS_KEYS)}
              onChange={(field, value) =>
                setForm((previous) => ({
                  ...previous,
                  [storedKey(field, LOCATION_ADDRESS_KEYS)]: value,
                }))
              }
            />
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-gray-800">
              GPS Coordinates (Optional)
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className={labelClass}>Latitude</label>
                <input
                  name="latitude"
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  className={inputClass}
                  value={form.latitude}
                  onChange={handleChange}
                  placeholder="e.g. 28.6139"
                />
              </div>
              <div>
                <label className={labelClass}>Longitude</label>
                <input
                  name="longitude"
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  className={inputClass}
                  value={form.longitude}
                  onChange={handleChange}
                  placeholder="e.g. 77.2090"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? "Saving..." : editingId ? "Update Location" : "Create Location"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="font-semibold text-gray-900">
            Location List ({filteredLocations.length})
          </h2>

          <button
            onClick={() => loadLocations()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-gray-500">
            Loading locations...
          </div>
        ) : filteredLocations.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">
            <MapPin size={30} className="mx-auto mb-2 text-gray-400" />
            No locations found. Add your first location.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600">
                <tr>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Business Unit</th>
                  <th className="px-4 py-3">Address</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredLocations.map((item) => (
                  <tr key={item._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{item.name}</div>
                      <div className="text-xs text-gray-500">{item.code || "—"}</div>
                    </td>
                    <td className="px-4 py-3">{item.type}</td>
                    <td className="px-4 py-3">
                      {item.businessUnit?.name || "Company-wide"}
                    </td>
                    <td className="px-4 py-3">
                      {[
                        item.address?.city,
                        item.address?.state,
                        item.address?.country,
                      ].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-4 py-3">{item.phone || "—"}</td>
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
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleEdit(item)}
                          title="Edit"
                          className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          onClick={() => handleStatus(item)}
                          title={item.isActive ? "Deactivate" : "Activate"}
                          className="rounded-lg p-2 text-gray-600 hover:bg-gray-100"
                        >
                          <Power size={16} />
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
