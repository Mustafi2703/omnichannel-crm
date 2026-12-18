"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shield, UserPlus, Users } from "lucide-react";
import { useCurrentUser, useLocale } from "@/components/ClientProviders";
import { PageHeader, EmptyState } from "@/components/PageHeader";
import { t } from "@/lib/i18n";

type AppRole = "OWNER" | "ADMIN" | "AGENT";

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt?: string | null;
};

const emptyForm = { name: "", email: "", password: "", role: "AGENT" as AppRole };

export default function UsersPage() {
  const { locale } = useLocale();
  const { role: currentRole } = useCurrentUser();
  const tr = locale === "tr";
  const canManage = currentRole === "OWNER" || currentRole === "ADMIN";
  const [users, setUsers] = useState<UserRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const response = await fetch("/api/admin/users");
    const data = await response.json().catch(() => ({}));
    setLoaded(true);
    if (!response.ok) {
      setError(data.error?.message || (tr ? "Kullanıcılar yüklenemedi." : "Users could not be loaded."));
      return;
    }
    setUsers(data.users || []);
  }

  useEffect(() => {
    if (!canManage) return;
    void load();
    // Reload when the language changes so an error is shown in that language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, canManage]);

  function messageFor(data: { error?: { message?: string; code?: string } }, fallback: string) {
    if (data.error?.code === "VALIDATION_ERROR" && /12/.test(data.error.message || "")) {
      return tr ? "Geçici şifre en az 12 karakter olmalı." : "The temporary password must be at least 12 characters.";
    }
    return data.error?.message || fallback;
  }

  async function createUser(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await response.json().catch(() => ({}));
    setLoading(false);
    if (!response.ok) {
      setError(messageFor(data, tr ? "Kullanıcı eklenemedi." : "The user could not be added."));
      return;
    }
    setForm(emptyForm);
    setNotice(tr ? "Hesap açıldı. İlk girişte şifre değişecek." : "Account created. The password must be changed at first login.");
    await load();
  }

  async function updateUser(id: string, body: Record<string, unknown>, success: string) {
    setLoading(true);
    setError("");
    setNotice("");
    const response = await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    setLoading(false);
    if (!response.ok) {
      setError(messageFor(data, tr ? "Kullanıcı güncellenemedi." : "The user could not be updated."));
      return;
    }
    setNotice(success);
    setResetFor(null);
    setResetPassword("");
    await load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Users}
        title={t(locale, "users")}
        description={tr ? "Hesap açın, rol verin, kapatın veya geçici şifre belirleyin." : "Add accounts, set roles, deactivate, or set a temporary password."}
      />
      {!canManage ? <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{tr ? "Bu sayfa yalnızca yöneticilere açıktır." : "This page is only available to administrators."}</p> : null}
      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
      {notice ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : null}

      {canManage ? <form onSubmit={createUser} className="ea-card-pad grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_160px_auto] xl:items-end">
        <label className="ea-label">
          {tr ? "Ad" : "Name"}
          <input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="ea-input mt-1.5 normal-case tracking-normal" />
        </label>
        <label className="ea-label">
          {tr ? "E-posta" : "Email"}
          <input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="ea-input mt-1.5 normal-case tracking-normal" />
        </label>
        <label className="ea-label">
          {tr ? "Geçici şifre" : "Temporary password"}
          <input required type="text" minLength={12} autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="ea-input mt-1.5 normal-case tracking-normal" />
        </label>
        <label className="ea-label">
          {tr ? "Rol" : "Role"}
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as AppRole })} className="ea-input mt-1.5">
            <option value="AGENT">AGENT</option>
            <option value="ADMIN">ADMIN</option>
            {currentRole === "OWNER" ? <option value="OWNER">OWNER</option> : null}
          </select>
        </label>
        <button disabled={loading} className="ea-btn-primary">
          <UserPlus className="h-4 w-4" />
          {tr ? "Ekle" : "Add"}
        </button>
      </form> : null}

      {!canManage || !loaded ? null : users.length === 0 ? (
        <EmptyState icon={Shield} title={t(locale, "noData")} />
      ) : (
        <div className="ea-table-wrap">
          <table className="ea-table min-w-[860px]">
            <thead>
              <tr>
                <th>{tr ? "Ad" : "Name"}</th>
                <th>{tr ? "E-posta" : "Email"}</th>
                <th>{tr ? "Rol" : "Role"}</th>
                <th>{tr ? "Durum" : "Status"}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td className="font-medium text-ea-950">{user.name}</td>
                  <td>{user.email}</td>
                  <td>
                    <select
                      value={user.role}
                      disabled={loading || (user.role === "OWNER" && currentRole !== "OWNER")}
                      onChange={(event) => void updateUser(user.id, { role: event.target.value }, tr ? "Rol güncellendi." : "Role updated.")}
                      className="ea-input w-auto py-1.5 text-xs"
                    >
                      <option value="AGENT">AGENT</option>
                      <option value="ADMIN">ADMIN</option>
                      {currentRole === "OWNER" || user.role === "OWNER" ? <option value="OWNER">OWNER</option> : null}
                    </select>
                  </td>
                  <td>
                    <div className="flex flex-col gap-1 text-xs">
                      <span>{user.isActive ? (tr ? "Aktif" : "Active") : (tr ? "Kapalı" : "Inactive")}</span>
                      {user.mustChangePassword ? <span className="font-semibold text-amber-700">{tr ? "İlk girişte şifre değişecek" : "Must change password"}</span> : null}
                    </div>
                  </td>
                  <td>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void updateUser(user.id, { isActive: !user.isActive }, user.isActive ? (tr ? "Hesap kapatıldı." : "Account deactivated.") : (tr ? "Hesap açıldı." : "Account reactivated."))}
                        className="ea-btn-sm"
                      >
                        {user.isActive ? (tr ? "Kapat" : "Deactivate") : (tr ? "Aç" : "Reactivate")}
                      </button>
                      <button type="button" disabled={loading} onClick={() => { setResetFor(user.id); setResetPassword(""); }} className="ea-btn-sm">
                        {tr ? "Şifre sıfırla" : "Reset password"}
                      </button>
                    </div>
                    {resetFor === user.id ? (
                      <form
                        className="mt-2 flex justify-end gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void updateUser(user.id, { password: resetPassword }, tr ? "Geçici şifre kaydedildi. İlk girişte değişecek." : "Temporary password saved. It must be changed at first login.");
                        }}
                      >
                        <input
                          required
                          minLength={12}
                          type="text"
                          value={resetPassword}
                          onChange={(event) => setResetPassword(event.target.value)}
                          placeholder={tr ? "En az 12 karakter" : "At least 12 characters"}
                          className="ea-input w-44 py-1.5 text-xs normal-case tracking-normal"
                        />
                        <button disabled={loading} className="ea-btn-primary px-3 py-1.5 text-xs">
                          {tr ? "Kaydet" : "Save"}
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
