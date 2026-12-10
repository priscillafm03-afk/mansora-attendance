import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock3,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  Search,
  Plus,
  Copy,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  type Workspace,
  type Row,
  today,
  time,
  late,
  hours,
  initials,
  validRange,
  csv,
} from "./attendance";

async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(data.error || "Please try again."), {
      status: response.status,
    });
  return data;
}
function App() {
  const [data, setData] = useState<Workspace | null>(null),
    [signedOut, setSignedOut] = useState(false);
  const [tab, setTab] = useState<"today" | "history" | "team">("today"),
    [date, setDate] = useState(today),
    [from, setFrom] = useState(() => today().slice(0, 7) + "-01"),
    [to, setTo] = useState(today);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [token, setToken] = useState(() => {
      const value =
        new URLSearchParams(location.hash.slice(1)).get("activate") || "";
      return value;
    });
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [now, setNow] = useState(new Date());
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false),
    [staffName, setStaffName] = useState(""),
    [staffEmail, setStaffEmail] = useState(""),
    [invite, setInvite] = useState("");
  const [showFormer, setShowFormer] = useState(false);
  useEffect(() => {
    function readActivationLink() {
      const value = new URLSearchParams(location.hash.slice(1)).get("activate");
      if (value) {
        setToken(value);
        setError("");
        setPassword("");
        history.replaceState(null, "", "/");
      }
    }
    readActivationLink();
    window.addEventListener("hashchange", readActivationLink);
    return () => window.removeEventListener("hashchange", readActivationLink);
  }, []);
  const controller = useRef<AbortController | null>(null),
    loadedRange = useRef("");
  const queryFrom = tab === "today" ? date : from,
    queryTo = tab === "today" ? date : to;
  const rangeOK = validRange(queryFrom, queryTo);
  const rangeKey = queryFrom + "|" + queryTo;
  async function refresh() {
    if (!validRange(queryFrom, queryTo)) return;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setLoading(true);
    setError("");
    try {
      const result = await api<Workspace>(
        "/api/attendance?from=" + queryFrom + "&to=" + queryTo,
        undefined,
        next.signal,
      );
      loadedRange.current = rangeKey;
      setData(result);
      setSignedOut(false);
    } catch (e) {
      if (next.signal.aborted) return;
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        setData(null);
        setSignedOut(true);
      } else setError(err.message);
    } finally {
      if (!next.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
    setPage(1);
    return () => controller.current?.abort();
  }, [queryFrom, queryTo]);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    setPage(1);
  }, [search, status, tab]);
  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        token ? "/api/activate" : "/api/login",
        token ? { token, password } : { email, password },
      );
      setPassword("");
      setToken("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function clock(action: "in" | "out") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ message: string }>("/api/attendance", {
        action,
      });
      setNotice(result.message);
      await refresh();
    } catch (e) {
      await refresh();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await api("/api/logout", {});
      controller.current?.abort();
      setData(null);
      setSignedOut(true);
      setTab("today");
      setInvite("");
      setNotice("");
      setPassword("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function inviteStaff(event?: FormEvent, id?: string) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    setInvite("");
    try {
      const result = await api<{ activationUrl: string }>(
        "/api/team",
        id
          ? { action: "reinvite", id }
          : { action: "invite", name: staffName, email: staffEmail },
      );
      setInvite(result.activationUrl);
      setStaffName("");
      setStaffEmail("");
      setAdding(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeStaff(
    id: string,
    name: string,
    action: "deactivate" | "restore",
  ) {
    if (
      action === "deactivate" &&
      !window.confirm(
        `Remove ${name} from the current team? They will be signed out and unable to sign in. Their attendance history will be kept. You can restore the account later.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    setInvite("");
    try {
      const result = await api<{ message: string }>("/api/team", {
        action,
        id,
      });
      await refresh();
      setNotice(result.message);
    } catch (e) {
      await refresh();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const currentStaff =
    data?.staff.filter((s) => s.deactivated_at == null) || [];
  const formerStaff = data?.staff.filter((s) => s.deactivated_at != null) || [];
  const displayedStaff = showFormer ? formerStaff : currentStaff;
  const rows = (data?.rows || []).filter(
    (row) =>
      (tab !== "today" || row.date === date) &&
      row.name.toLowerCase().includes(search.toLowerCase()) &&
      (status === "all" ||
        (status === "working" && !row.clock_out) ||
        (status === "completed" && !!row.clock_out) ||
        (status === "late" && late(row))),
  );
  const pages = Math.max(1, Math.ceil(rows.length / 20)),
    currentPage = Math.min(page, pages),
    visible = rows.slice((currentPage - 1) * 20, currentPage * 20);
  const fresh = rangeOK && !loading && loadedRange.current === rangeKey;
  const totalHours = rows.reduce((sum, row) => sum + hours(row), 0);
  function exportRows() {
    const url = URL.createObjectURL(
      new Blob([csv(rows)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "Mansora-attendance-" + queryFrom + "-to-" + queryTo + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const name = data?.profile.name.split(" ")[0] || "there";
  const navigation: Array<["today" | "history" | "team", string, LucideIcon]> =
    [
      ["today", "Attendance", Clock3],
      ["history", "Attendance history", CalendarDays],
    ];
  if (data?.admin) navigation.push(["team", "My team", Users]);
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside>
        <a className="brand" href="/">
          <img src="/mansora-logo.jpeg" alt="Mansora logo" />
          <span>
            MANSORA<small>CONSULTING &amp; BUSINESS SOLUTIONS</small>
          </span>
        </a>
        <div className="workspace">TEAM WORKSPACE</div>
        <nav aria-label="Workspace">
          {navigation.map(([id, label, Icon]) => (
            <button
              key={id}
              disabled={!data}
              aria-current={tab === id ? "page" : undefined}
              className={tab === id ? "selected" : ""}
              onClick={() => {
                setTab(id as typeof tab);
                setSearch("");
                setStatus("all");
                setInvite("");
              }}
            >
              <Icon size={19} />
              {label}
            </button>
          ))}
        </nav>
        <div className="aside-bottom">
          <div className="gold-mark">Clarity in every day.</div>
          <p>
            A simple record of when
            <br />
            your team starts and finishes.
          </p>
          <span>
            <ShieldCheck size={15} />
            Private team workspace
          </span>
        </div>
      </aside>
      <main id="main">
        <header>
          <span>
            People &amp; operations <span className="slash">/</span>{" "}
            {tab === "team" ? "My team" : "Attendance"}
          </span>
          <span className="timezone">
            <span className="dot" />
            Accra, Ghana · GMT
          </span>
        </header>
        <div className="content">
          <div className="heading">
            <div>
              <div className="eyebrow">MANSORA ATTENDANCE</div>
              <h1>
                {tab === "team"
                  ? "A team you can count on."
                  : tab === "history"
                    ? "Every working day, on record."
                    : "A good day starts here."}
              </h1>
              <p>
                {tab === "team"
                  ? "Manage your employee accounts and activation links."
                  : data?.admin
                    ? `Welcome, ${name}. Here’s your team’s working day.`
                    : "Clock in when you arrive. Clock out when you close."}
              </p>
            </div>
            <div className="date-label">
              {now.toLocaleDateString("en-GB", {
                weekday: "long",
                timeZone: "Africa/Accra",
              })}
              <strong>
                {now.toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "Africa/Accra",
                })}
              </strong>
            </div>
          </div>
          {error && (
            <div role="alert" className="alert">
              {error}
              <button onClick={() => void refresh()}>Refresh</button>
            </div>
          )}
          {notice && (
            <div role="status" className="notice">
              <Check size={18} />
              {notice}
              <button
                aria-label="Dismiss notification"
                className="text-button"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {loading && !data && !signedOut && (
            <p role="status" className="loading">
              Loading your attendance workspace…
            </p>
          )}
          {(signedOut || token) && (
            <section className="welcome">
              <Clock3 size={38} />
              <h2>
                {token ? "Welcome to Mansora." : "Welcome back to Mansora."}
              </h2>
              <p>
                {token
                  ? "Set a password to activate your attendance account."
                  : "Sign in with your email and password to record your working day."}
              </p>
              <form className="login-form" onSubmit={submitLogin}>
                {!token && (
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Your email address"
                    />
                  </label>
                )}
                <label>
                  {token ? "Choose a password" : "Password"}
                  <input
                    type="password"
                    autoComplete={token ? "new-password" : "current-password"}
                    minLength={token ? 12 : 1}
                    maxLength={token ? 128 : 256}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      token ? "At least 12 characters" : "Your password"
                    }
                  />
                </label>
                <button className="primary" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : token
                      ? "Activate my account"
                      : "Sign in"}
                  <ArrowRight size={18} />
                </button>
              </form>
              <p className="muted">
                {token
                  ? "Your activation link can be used once."
                  : "First time here? Open your personal activation link from your team lead."}
              </p>
              {token && (
                <button className="text-button" onClick={() => setToken("")}>
                  Back to sign in
                </button>
              )}
            </section>
          )}
          {data && !token && (
            <>
              {tab !== "team" && (
                <section className="hero">
                  <div>
                    <span className="hero-label">
                      {data.employee?.name || "TEAM LEAD OVERVIEW"}
                    </span>
                    <div className="live-time">
                      {now.toLocaleTimeString("en-GB", {
                        timeZone: "Africa/Accra",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      <span>
                        {String(now.getUTCSeconds()).padStart(2, "0")}
                      </span>
                    </div>
                    <p>
                      {data.employee
                        ? data.open
                          ? "You’re clocked in. Have a productive day."
                          : data.today?.clock_out
                            ? "All done for today. See you next working day."
                            : "Ready when you are. Your arrival time saves automatically."
                        : "A clear picture of arrivals, departures and time at work."}
                    </p>
                    {data.employee && (
                      <>
                        <div className="clock-actions">
                          <button
                            className="clock-in"
                            disabled={busy || !!data.open || !!data.today}
                            onClick={() => void clock("in")}
                          >
                            <LogIn size={19} />
                            Clock in
                          </button>
                          <button
                            className="clock-out"
                            disabled={busy || !data.open}
                            onClick={() => void clock("out")}
                          >
                            <LogOut size={19} />
                            Clock out
                          </button>
                        </div>
                        <p className="shift-detail">
                          {data.open
                            ? `Clocked in ${data.open.date} at ${time(data.open.clock_in)}`
                            : data.today
                              ? `Today: ${time(data.today.clock_in)} – ${time(data.today.clock_out)}`
                              : "Clock actions always apply to your current workday."}
                        </p>
                      </>
                    )}
                  </div>
                  <div className="hero-side">
                    <Clock3 size={68} strokeWidth={1} />
                    <strong>
                      {data.employee
                        ? data.open
                          ? "Currently at work"
                          : data.today?.clock_out
                            ? "Day completed"
                            : "Not clocked in"
                        : "Your people. Your daily picture."}
                    </strong>
                    <span>
                      {data.employee
                        ? "Times use Ghana time"
                        : "Standard arrival · 8:00 am"}
                    </span>
                  </div>
                </section>
              )}
              {tab === "team" ? (
                <section className="panel">
                  <div className="panel-top">
                    <div>
                      <h2>Your Mansora team</h2>
                      <p>
                        {currentStaff.length} current employee
                        {currentStaff.length !== 1 ? "s" : ""} ·{" "}
                        {currentStaff.filter((s) => s.active).length} activated
                        accounts
                      </p>
                    </div>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        setAdding(!adding);
                        setShowFormer(false);
                      }}
                    >
                      <Plus size={16} />
                      {adding ? "Cancel" : "Add employee"}
                    </button>
                  </div>
                  {adding && (
                    <form
                      className="invite-form"
                      onSubmit={(e) => void inviteStaff(e)}
                    >
                      <label>
                        Full name
                        <input
                          required
                          minLength={2}
                          maxLength={100}
                          value={staffName}
                          onChange={(e) => setStaffName(e.target.value)}
                        />
                      </label>
                      <label>
                        Sign-in email
                        <input
                          required
                          type="email"
                          maxLength={254}
                          value={staffEmail}
                          onChange={(e) => setStaffEmail(e.target.value)}
                        />
                      </label>
                      <button className="primary" disabled={busy}>
                        Create activation link
                      </button>
                    </form>
                  )}
                  {invite && (
                    <div className="invite-result" role="status">
                      <strong>Share this activation link privately</strong>
                      <p>
                        Valid for 7 days and one use. A new link replaces any
                        previous pending link. No email has been sent.
                      </p>
                      <input
                        aria-label="Employee activation link"
                        readOnly
                        value={invite}
                        onFocus={(e) => e.target.select()}
                      />
                      <button
                        className="secondary"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(invite);
                            setNotice("Activation link copied.");
                          } catch {
                            setNotice("Select the link and copy it manually.");
                          }
                        }}
                      >
                        <Copy size={16} />
                        Copy link
                      </button>
                      <button
                        className="text-button"
                        onClick={() => setInvite("")}
                      >
                        Hide link
                      </button>
                    </div>
                  )}
                  <div
                    className="team-filter"
                    role="group"
                    aria-label="Employee list"
                  >
                    <button
                      className="secondary"
                      aria-pressed={!showFormer}
                      onClick={() => setShowFormer(false)}
                    >
                      Current employees ({currentStaff.length})
                    </button>
                    <button
                      className="secondary"
                      aria-pressed={showFormer}
                      onClick={() => setShowFormer(true)}
                    >
                      Former employees ({formerStaff.length})
                    </button>
                  </div>
                  <div className="team-list">
                    {displayedStaff.map((staff) => (
                      <div className="team-item" key={staff.id}>
                        <div className="avatar">{initials(staff.name)}</div>
                        <div className="staff-name">
                          <strong>{staff.name}</strong>
                          <small>Employee</small>
                        </div>
                        <div className="account-detail">
                          <small>Sign-in email</small>
                          <strong>{staff.email}</strong>
                          <span
                            className={
                              "badge " +
                              (staff.deactivated_at != null
                                ? "removed"
                                : staff.active
                                  ? "ontime"
                                  : "late")
                            }
                          >
                            {staff.deactivated_at != null
                              ? "Access removed"
                              : staff.active
                                ? "Account activated"
                                : "Awaiting activation"}
                          </span>
                        </div>
                        {!staff.active && staff.deactivated_at == null && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() =>
                              void inviteStaff(undefined, staff.id)
                            }
                          >
                            New activation link
                          </button>
                        )}
                        <button
                          className="secondary"
                          disabled={busy}
                          aria-label={`${staff.deactivated_at != null ? "Restore" : "Remove"} ${staff.name}`}
                          onClick={() =>
                            void changeStaff(
                              staff.id,
                              staff.name,
                              staff.deactivated_at != null
                                ? "restore"
                                : "deactivate",
                            )
                          }
                        >
                          {staff.deactivated_at != null
                            ? "Restore employee"
                            : "Remove employee"}
                        </button>
                      </div>
                    ))}
                    {!displayedStaff.length && (
                      <div className="empty">
                        <Users />
                        <h3>
                          {showFormer
                            ? "No former employees"
                            : "Your team starts here"}
                        </h3>
                        <p>
                          {showFormer
                            ? "Removed employees will appear here. Their attendance history stays available."
                            : "Add an employee to create their personal activation link."}
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="helper">
                    <ShieldCheck size={18} />
                    <p>
                      Employees see their own records. Only the team lead can
                      see everyone’s attendance, add employees and remove
                      access. Removing an employee keeps their attendance
                      history.
                    </p>
                  </div>
                </section>
              ) : (
                <>
                  <div className="stats">
                    {[
                      [
                        tab === "today" ? "Clocked in" : "Attendance records",
                        rows.length,
                        "Recorded arrivals",
                      ],
                      [
                        "Currently working",
                        rows.filter((row) => !row.clock_out).length,
                        "Open attendance records",
                      ],
                      [
                        "Hours completed",
                        totalHours.toFixed(1),
                        "Elapsed shift time, including breaks",
                      ],
                    ].map(([label, value, description]) => (
                      <div className="stat" key={label}>
                        <span>{label}</span>
                        <strong>{fresh ? value : "—"}</strong>
                        <small>{description}</small>
                      </div>
                    ))}
                  </div>
                  <section className="panel" aria-busy={loading}>
                    <div className="panel-top">
                      <div>
                        <h2>
                          {tab === "today"
                            ? "Daily attendance"
                            : "Attendance history"}
                        </h2>
                        <p>
                          {tab === "today"
                            ? "Arrivals and departures for your selected day."
                            : "Review and export the saved attendance register."}
                        </p>
                      </div>
                      <button
                        className="secondary"
                        onClick={() => void refresh()}
                        disabled={loading || busy || !rangeOK}
                      >
                        <RefreshCw
                          size={16}
                          className={loading ? "spinning" : ""}
                        />
                        Refresh
                      </button>
                    </div>
                    <div className="filters">
                      {tab === "today" ? (
                        <label>
                          Attendance date
                          <input
                            aria-label="Attendance date"
                            type="date"
                            required
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                          />
                        </label>
                      ) : (
                        <>
                          <label>
                            From
                            <input
                              type="date"
                              required
                              value={from}
                              onChange={(e) => setFrom(e.target.value)}
                            />
                          </label>
                          <label>
                            To
                            <input
                              type="date"
                              required
                              value={to}
                              onChange={(e) => setTo(e.target.value)}
                            />
                          </label>
                        </>
                      )}
                      <button
                        className="secondary export"
                        disabled={!fresh || !rows.length}
                        onClick={exportRows}
                      >
                        <Download size={16} />
                        Export {tab === "today" ? "day" : "CSV"}
                      </button>
                    </div>
                    {!rangeOK && (
                      <p className="range-error" role="alert">
                        Choose a valid date range of up to one year, with the
                        start before the end.
                      </p>
                    )}
                    <div className="search-filters">
                      <label className="search-label">
                        <Search size={16} />
                        <input
                          aria-label="Search employees"
                          placeholder="Search employees…"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </label>
                      <label className="status-label">
                        Status
                        <select
                          value={status}
                          onChange={(e) => setStatus(e.target.value)}
                        >
                          <option value="all">All records</option>
                          <option value="working">Currently working</option>
                          <option value="completed">Completed</option>
                          <option value="late">After 8:00 am</option>
                        </select>
                      </label>
                    </div>
                    {fresh ? (
                      <>
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th scope="col">Employee</th>
                                {tab === "history" && <th scope="col">Date</th>}
                                <th scope="col">Clock in</th>
                                <th scope="col">Clock out</th>
                                <th scope="col">Hours</th>
                                <th scope="col">Arrival</th>
                              </tr>
                            </thead>
                            <tbody>
                              {visible.map((row) => (
                                <AttendanceRow
                                  key={row.id}
                                  row={row}
                                  history={tab === "history"}
                                />
                              ))}
                            </tbody>
                          </table>
                          {!rows.length && (
                            <div className="empty">
                              <CalendarDays size={30} />
                              <h3>
                                {search || status !== "all"
                                  ? "No matching records"
                                  : "No attendance recorded"}
                              </h3>
                              <p>
                                {search || status !== "all"
                                  ? "Try another name or select all records."
                                  : "Clock-ins will appear here for the selected dates."}
                              </p>
                            </div>
                          )}
                        </div>
                        <div className="table-foot">
                          <span>
                            Ghana time · Hours include breaks · Export includes
                            all {rows.length} matching record
                            {rows.length !== 1 ? "s" : ""}.
                          </span>
                          <div className="pagination">
                            <button
                              aria-label="Previous page"
                              disabled={currentPage <= 1}
                              onClick={() => setPage(currentPage - 1)}
                            >
                              Previous
                            </button>
                            <span>
                              {currentPage} / {pages}
                            </span>
                            <button
                              aria-label="Next page"
                              disabled={currentPage >= pages}
                              onClick={() => setPage(currentPage + 1)}
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <p className="empty" role="status">
                        {loading
                          ? "Loading attendance…"
                          : rangeOK
                            ? "Refresh to reload attendance."
                            : "Update your date selection to view attendance."}
                      </p>
                    )}
                  </section>
                  {data.admin && (
                    <div className="setup-link">
                      <Users size={20} />
                      <p>
                        <strong>Your team, connected.</strong> Manage individual
                        accounts and activation links in one place.
                      </p>
                      <button onClick={() => setTab("team")}>
                        Manage team
                        <ArrowUpRight size={17} />
                      </button>
                    </div>
                  )}
                </>
              )}
              <div className="signed-in">
                <span>Signed in as {data.email}</span>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void logout()}
                >
                  Sign out of account
                </button>
              </div>
            </>
          )}
          <footer>
            <span>Mansora Consulting &amp; Business Solutions</span>
            <span>Clarity · Integrity · Responsive · Impact</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
function AttendanceRow({ row, history }: { row: Row; history: boolean }) {
  return (
    <tr>
      <td>
        <div className="employee-cell">
          <span className="avatar small">{initials(row.name)}</span>
          <strong>{row.name}</strong>
        </div>
      </td>
      {history && <td>{row.date}</td>}
      <td>{time(row.clock_in)}</td>
      <td>{time(row.clock_out)}</td>
      <td>
        {row.clock_out ? (
          hours(row).toFixed(2) + " h"
        ) : (
          <span className="working-dot">In progress</span>
        )}
      </td>
      <td>
        <span className={"badge " + (late(row) ? "late" : "ontime")}>
          {late(row) ? "After 8:00 am" : "On time"}
        </span>
      </td>
    </tr>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
