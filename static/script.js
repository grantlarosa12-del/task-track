
// ==========================================
// TASK TRACK - JAVASCRIPT
// ==========================================

// ---------- CONFIGURATION ----------
const KEY = 'tasktrack_v1';
let mem = null;

const $ = s => document.querySelector(s);
const p2 = n => String(n).padStart(2, '0');

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
}[c]));

const uid = () => Math.random().toString(36).slice(2, 10);

const hash = s => {
    let h = 5381;

    for (const c of s) {
        h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    }

    return h.toString(16);
};

const iso = d =>
    d.getFullYear() + '-' +
    p2(d.getMonth() + 1) + '-' +
    p2(d.getDate());

const parse = s => {
    const [a, b, c] = s.split('-');
    return new Date(+a, b - 1, +c);
};

const todayS = () => iso(new Date());

const diff = s =>
    Math.round((parse(s) - parse(todayS())) / 864e5);

const DAYS = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday'
];

// ---------- DATABASE / STORAGE ----------
// SQLite is the main storage through the Flask API.
// localStorage is retained as a local backup.

let db = {
    users: [{
        id: 'admin',
        name: 'Administrator',
        email: 'admin@tasktrack.com',
        pw: hash('admin123'),
        role: 'admin',
        active: true
    }],
    tasks: [],
    notes: [],
    classes: [],
    posts: [],
    notified: {},
    session: null
};

let saveQueue = Promise.resolve();

function save() {
    try {
        localStorage.setItem(KEY, JSON.stringify(db));
    } catch (error) {
        console.warn('Local backup could not be saved:', error);
    }

    saveQueue = saveQueue
        .then(() => fetch('/api/state', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(db)
        }))
        .then(response => {
            if (!response.ok) {
                throw new Error('Database save failed');
            }
        })
        .catch(error => {
            console.error(error);
            toast('Could not sync with database. Check your connection.');
        });
}

// ---------- APPLICATION STATE ----------
let view = 'dash';
let authMode = 'login';
let authErr = '';

let cal = {
    mode: 'month',
    d: todayS()
};

let flt = {
    st: 'all',
    pr: 'all',
    sub: 'all',
    q: ''
};

let nflt = {
    sub: 'all',
    q: ''
};

let pending = null;

// ---------- HELPER FUNCTIONS ----------
const me = () =>
    db.users.find(u => u.id === db.session && u.active);

const toast = m => {
    const t = $('#toast');
    t.textContent = m;
    t.className = 'on';

    setTimeout(() => t.className = '', 2200);
};

const dueTxt = s => {
    const d = diff(s);

    return d < 0
        ? `<span class="over">Overdue by ${-d} day${d < -1 ? 's' : ''}</span>`
        : d === 0
            ? '<b class="over">Due today</b>'
            : d === 1
                ? 'Due tomorrow'
                : `Due in ${d} days`;
};

const W = {
    High: 0,
    Medium: 1,
    Low: 2
};

const mine = u =>
    db.tasks.filter(t => t.uid === u.id);

const sortT = a =>
    a.sort((x, y) =>
        (x.done - y.done) ||
        x.due.localeCompare(y.due) ||
        W[x.priority] - W[y.priority]
    );

const subjects = u => [
    ...new Set([
        ...mine(u).map(t => t.subject),
        ...db.notes.filter(n => n.uid === u.id).map(n => n.subject),
        ...db.classes.filter(c => c.uid === u.id).map(c => c.subject)
    ].filter(Boolean))
].sort();

const sel = (arr, v) =>
    arr.map(x =>
        `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`
    ).join('');


// ==========================================
// AUTHENTICATION
// ==========================================

function authView() {
    const L = authMode === 'login';

    return `
    <div class="auth">
        <div class="card">

            <h2 style="text-align:center">
                ✅ Task Track
            </h2>

            <p class="mut" style="text-align:center;margin-top:-6px">
                Your tasks, deadlines and notes in one place.
            </p>

            <form data-form="${authMode}">

                ${L ? '' : `
                    <label>Full name</label>
                    <input name="name" required>
                `}

                <label>Email</label>
                <input name="email" type="email" required>

                <label>Password${L ? '' : ' (min. 6 characters)'}</label>
                <input
                    name="pw"
                    type="password"
                    required
                    minlength="${L ? 1 : 6}"
                >

                ${L ? '' : `
                    <label>I am a</label>
                    <select name="role">
                        <option value="student">Student</option>
                        <option value="teacher">Teacher / Instructor</option>
                    </select>
                `}

                <div class="err">${esc(authErr)}</div>
                <br>

                <button class="btn" style="width:100%">
                    ${L ? 'Log in' : 'Create account'}
                </button>

            </form>

            <p class="mut" style="text-align:center">
                <a href="#" data-act="swap">
                    ${L ? 'No account? Sign up' : 'Have an account? Log in'}
                </a>
            </p>

            ${L ? `
                <p class="mut" style="text-align:center">
                    Admin demo: admin@tasktrack.com / admin123
                </p>
            ` : ''}

        </div>
    </div>
    `;
}


// ==========================================
// MAIN APPLICATION SHELL
// ==========================================

function shell(u) {

    const nav = {
        student: [
            ['dash', 'Dashboard'],
            ['tasks', 'Tasks'],
            ['cal', 'Calendar'],
            ['notes', 'Notes'],
            ['time', 'Timetable'],
            ['board', 'Class Board']
        ],

        teacher: [
            ['board', 'Class Board']
        ],

        admin: [
            ['admin', 'Admin Panel']
        ]

    }[u.role];

    if (!nav.some(n => n[0] === view)) {
        view = nav[0][0];
    }

    const n = u.role === 'student'
        ? alerts(u).length
        : 0;

    return `
    <header>

        <span class="logo">
            ✅ Task Track
        </span>

        <nav>
            ${nav.map(([k, l]) => `
                <button
                    class="nb${view === k ? ' on' : ''}"
                    data-act="nav"
                    data-id="${k}"
                >
                    ${l}
                </button>
            `).join('')}
        </nav>

        ${u.role === 'student' ? `
            <button
                class="nb"
                data-act="nav"
                data-id="dash"
                title="Reminders"
            >
                🔔${n ? ` <b class="over">${n}</b>` : ''}
            </button>
        ` : ''}

        <span class="mut">
            ${esc(u.name)} (${u.role})
        </span>

        <button class="btn g s" data-act="logout">
            Log out
        </button>

    </header>

    <main>
        ${({
            dash,
            tasks: tasksView,
            cal: calView,
            notes: notesView,
            time: timeView,
            board: boardView,
            admin: adminView
        })[view](u)}
    </main>
    `;
}


// ==========================================
// REMINDERS AND NOTIFICATIONS
// ==========================================

function alerts(u) {
    const out = [];

    sortT(mine(u).filter(t => !t.done)).forEach(t => {

        const d = diff(t.due);

        if (d < 0) {
            out.push({
                c: 'al-r',
                m: `⚠️ “${t.title}” is overdue (${t.subject || 'No subject'})`,
                t
            });

        } else if (d === 0) {
            out.push({
                c: 'al-r',
                m: `⏰ “${t.title}” is due today${t.time ? ' at ' + t.time : ''}`,
                t
            });

        } else if (t.remind >= 0 && d <= t.remind) {
            out.push({
                c: 'al-y',
                m: `📌 “${t.title}” is due in ${d} day${d > 1 ? 's' : ''}`,
                t
            });
        }

    });

    return out;
}


function checkReminders() {

    const u = me();

    if (
        !u ||
        u.role !== 'student' ||
        !('Notification' in window) ||
        Notification.permission !== 'granted'
    ) {
        return;
    }

    alerts(u).forEach(a => {

        const k = a.t.id + todayS();

        if (!db.notified[k]) {

            db.notified[k] = 1;

            try {
                new Notification('Task Track', {
                    body: a.m
                });
            } catch (e) {}

        }

    });

    save();
}

setInterval(checkReminders, 60000);


// ==========================================
// DASHBOARD
// ==========================================

function dash(u) {

    const T = mine(u);
    const pend = T.filter(t => !t.done);
    const al = alerts(u);

    const dow = new Date().getDay();

    const cl = db.classes
        .filter(c => c.uid === u.id && +c.day === dow)
        .sort((a, b) => a.start.localeCompare(b.start));

    const next = sortT(pend.slice())
        .sort((a, b) =>
            a.due.localeCompare(b.due) ||
            W[a.priority] - W[b.priority]
        )
        .slice(0, 5);

    return `
    <h2>
        Hello, ${esc(u.name.split(' ')[0])} 👋
    </h2>

    <div class="stats">

        <div class="stat">
            <b>${pend.length}</b>
            <span>Pending tasks</span>
        </div>

        <div class="stat">
            <b>${pend.filter(t => diff(t.due) === 0).length}</b>
            <span>Due today</span>
        </div>

        <div class="stat">
            <b class="over">${pend.filter(t => diff(t.due) < 0).length}</b>
            <span>Overdue</span>
        </div>

        <div class="stat">
            <b>${T.filter(t => t.done).length}</b>
            <span>Completed</span>
        </div>

    </div>

    <div class="card">

        <h3>🔔 Reminders</h3>

        ${al.length
            ? al.map(a => `
                <div class="alert ${a.c}">
                    ${esc(a.m)}
                </div>
            `).join('')
            : '<div class="alert al-g">🎉 Nothing urgent. You are on track!</div>'
        }

        ${'Notification' in window && Notification.permission !== 'granted'
            ? '<button class="btn g s" data-act="notif">Turn on browser notifications</button>'
            : ''
        }

    </div>

    <div class="card">

        <h3>🎯 Do these first (by deadline, then priority)</h3>

        ${next.length
            ? next.map(t => `
                <div class="task">
                    <div class="grow">

                        <b>${esc(t.title)}</b>

                        <span class="badge p-${t.priority}">
                            ${t.priority}
                        </span>

                        <div class="mut">
                            ${esc(t.subject)} · ${dueTxt(t.due)}
                        </div>

                    </div>
                </div>
            `).join('<hr style="border:0;border-top:1px solid var(--bd)">')
            : '<p class="mut">No pending tasks. Add one in the Tasks tab, or <a href="#" data-act="sample">load sample data</a>.</p>'
        }

    </div>

    <div class="card">

        <h3>📚 Today’s classes (${DAYS[dow]})</h3>

        ${cl.length
            ? cl.map(c => `
                <div class="cls">
                    <b>${c.start}–${c.end}</b>
                    ${esc(c.subject)}
                    ${c.room ? '· ' + esc(c.room) : ''}
                </div>
            `).join('')
            : '<p class="mut">No classes scheduled today.</p>'
        }

    </div>
    `;
}

// ==========================================
// TASK MANAGEMENT
// ==========================================

function tasksView(u) {

    let T = mine(u);

    if (flt.st === 'pending') {
        T = T.filter(t => !t.done);
    }

    if (flt.st === 'done') {
        T = T.filter(t => t.done);
    }

    if (flt.pr !== 'all') {
        T = T.filter(t => t.priority === flt.pr);
    }

    if (flt.sub !== 'all') {
        T = T.filter(t => t.subject === flt.sub);
    }

    if (flt.q) {
        T = T.filter(t =>
            (t.title + t.notes).toLowerCase().includes(flt.q.toLowerCase())
        );
    }

    sortT(T);

    return `
    <h2>
        Tasks & Deadlines
        <button class="btn s" data-act="newtask" style="float:right">
            + New task
        </button>
    </h2>

    <div class="card row">

        <select data-flt="st">
            <option value="all">All status</option>
            <option value="pending"${flt.st === 'pending' ? ' selected' : ''}>Pending</option>
            <option value="done"${flt.st === 'done' ? ' selected' : ''}>Done</option>
        </select>

        <select data-flt="pr">
            <option value="all">All priorities</option>
            ${sel(['High', 'Medium', 'Low'], flt.pr)}
        </select>

        <select data-flt="sub">
            <option value="all">All subjects</option>
            ${sel(subjects(u), flt.sub)}
        </select>

        <input
            data-flt="q"
            placeholder="Search…"
            value="${esc(flt.q)}"
        >

    </div>

    ${T.length
        ? T.map(t => {

            const c = t.checklist || [];
            const dn = c.filter(x => x.d).length;

            return `
            <div class="card task${t.done ? ' done' : ''}">

                <input
                    type="checkbox"
                    data-act="done"
                    data-id="${t.id}"
                    ${t.done ? 'checked' : ''}
                >

                <div class="grow">

                    <div class="tt">
                        <b>${esc(t.title)}</b>
                    </div>

                    <span class="badge">
                        ${esc(t.subject || 'No subject')}
                    </span>

                    <span class="badge p-${t.priority}">
                        ${t.priority}
                    </span>

                    <span class="mut">
                        ${t.done ? 'Completed' : dueTxt(t.due)}
                        · ${t.due}${t.time ? ' ' + t.time : ''}
                    </span>

                    ${t.notes
                        ? `<div class="mut">${esc(t.notes)}</div>`
                        : ''
                    }

                    ${c.length
                        ? `
                            <div class="bar">
                                <i style="width:${Math.round(dn / c.length * 100)}%"></i>
                            </div>

                            <div class="mut">
                                ${dn}/${c.length} steps
                            </div>

                            ${c.map((x, i) => `
                                <label class="ck">

                                    <input
                                        type="checkbox"
                                        data-act="step"
                                        data-id="${t.id}"
                                        data-i="${i}"
                                        ${x.d ? 'checked' : ''}
                                    >

                                    ${esc(x.t)}

                                </label>
                            `).join('')}
                        `
                        : ''
                    }

                    <div style="margin-top:6px">

                        <button class="btn g s"
                            data-act="edittask"
                            data-id="${t.id}">
                            Edit
                        </button>

                        <button class="btn r s"
                            data-act="deltask"
                            data-id="${t.id}">
                            Delete
                        </button>

                    </div>

                </div>
            </div>
            `;

        }).join('')
        : '<div class="card mut">No tasks found. Click “+ New task” to add your first one.</div>'
    }
    `;
}


function taskForm(u, t) {

    t = t || {
        priority: 'Medium',
        remind: 1,
        due: todayS(),
        checklist: []
    };

    return `
    <h2>${t.id ? 'Edit' : 'New'} task</h2>

    <form data-form="task">

        <input type="hidden" name="id" value="${t.id || ''}">

        <label>Title *</label>
        <input name="title" required value="${esc(t.title)}">

        <div class="row">

            <div>
                <label>Subject</label>

                <input
                    name="subject"
                    list="subs"
                    value="${esc(t.subject)}"
                    placeholder="e.g. Math"
                >

                <datalist id="subs">
                    ${subjects(u).map(s => `<option>${esc(s)}</option>`).join('')}
                </datalist>
            </div>

            <div>
                <label>Priority</label>
                <select name="priority">
                    ${sel(['High', 'Medium', 'Low'], t.priority)}
                </select>
            </div>

        </div>

        <div class="row">

            <div>
                <label>Due date *</label>
                <input name="due" type="date" required value="${t.due}">
            </div>

            <div>
                <label>Time (optional)</label>
                <input name="time" type="time" value="${t.time || ''}">
            </div>

            <div>
                <label>Remind me</label>

                <select name="remind">
                    ${[
                        [-1, 'No reminder'],
                        [0, 'On the due day'],
                        [1, '1 day before'],
                        [2, '2 days before'],
                        [3, '3 days before'],
                        [7, '1 week before']
                    ].map(([v, l]) => `
                        <option value="${v}"${+t.remind === v ? ' selected' : ''}>
                            ${l}
                        </option>
                    `).join('')}
                </select>
            </div>

        </div>

        <label>Checklist (one step per line)</label>

        <textarea name="checklist" rows="3" placeholder="Research&#10;Write draft&#10;Proofread">${esc((t.checklist || []).map(x => x.t).join('\n'))}</textarea>

        <label>Notes</label>
        <textarea name="notes" rows="2">${esc(t.notes)}</textarea>

        <br>

        <button class="btn">Save task</button>

        <button class="btn g" type="button" data-act="close">
            Cancel
        </button>

    </form>
    `;
}

// ==========================================
// CALENDAR
// ==========================================

const tasksOn = (u, s) =>
    sortT(mine(u).filter(t => t.due === s));


function dayBlock(u, s) {

    const x = parse(s);

    const cl = db.classes
        .filter(c => c.uid === u.id && +c.day === x.getDay())
        .sort((a, b) => a.start.localeCompare(b.start));

    const ts = tasksOn(u, s);

    return cl.map(c => `
        <div class="cls">
            ${c.start}–${c.end} ${esc(c.subject)}
        </div>
    `).join('')

    + ts.map(t => `
        <div class="card" style="padding:8px;margin:4px 0">

            <b class="${t.done ? 'mut' : ''}">
                ${t.done ? '✓ ' : ''}
                ${esc(t.title)}
            </b>

            <span class="badge p-${t.priority}">
                ${t.priority}
            </span>

            <div class="mut">
                ${esc(t.subject)} ${t.time || ''}
            </div>

        </div>
    `).join('')

    || '<span class="mut">Free day</span>';
}


function calView(u) {

    const d = parse(cal.d);

    let body = '';
    let title = '';

    // ---------- MONTH VIEW ----------
    if (cal.mode === 'month') {

        const y = d.getFullYear();
        const m = d.getMonth();

        title = d.toLocaleString('en', {
            month: 'long',
            year: 'numeric'
        });

        const st = new Date(
            y,
            m,
            1 - new Date(y, m, 1).getDay()
        );

        body = '<div class="grid7">';

        body += DAYS.map(x => `
            <b class="dh">${x.slice(0, 3)}</b>
        `).join('');

        for (let i = 0; i < 42; i++) {

            const x = new Date(st);
            x.setDate(st.getDate() + i);

            const s = iso(x);
            const ts = tasksOn(u, s);

            body += `
                <div
                    class="cell${x.getMonth() !== m ? ' off' : ''}${s === todayS() ? ' today' : ''}"
                    data-act="day"
                    data-id="${s}"
                >

                    <span>${x.getDate()}</span>

                    ${ts.slice(0, 2).map(t => `
                        <i class="chip p-${t.priority}${t.done ? ' dn' : ''}">
                            ${esc(t.title)}
                        </i>
                    `).join('')}

                    ${ts.length > 2
                        ? `<small>+${ts.length - 2} more</small>`
                        : ''
                    }

                </div>
            `;
        }

        body += '</div>';

    }

    // ---------- WEEK VIEW ----------
    else if (cal.mode === 'week') {

        const st = new Date(d);
        st.setDate(d.getDate() - d.getDay());

        const en = new Date(st);
        en.setDate(st.getDate() + 6);

        title = `Week of ${
            st.toLocaleDateString('en', {
                month: 'short',
                day: 'numeric'
            })
        } – ${
            en.toLocaleDateString('en', {
                month: 'short',
                day: 'numeric'
            })
        }`;

        body = '<div class="wk">';

        for (let i = 0; i < 7; i++) {

            const x = new Date(st);
            x.setDate(st.getDate() + i);

            const s = iso(x);

            body += `
                <div
                    class="card"
                    style="${s === todayS() ? 'border-color:var(--pri)' : ''}"
                >

                    <h3>
                        ${DAYS[i].slice(0, 3)} ${x.getDate()}
                    </h3>

                    ${dayBlock(u, s)}

                </div>
            `;
        }

        body += '</div>';

    }

    // ---------- DAY VIEW ----------
    else {

        title = d.toLocaleDateString('en', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        });

        body = `
            <div class="card">

                ${dayBlock(u, cal.d)}

                <br>

                <button
                    class="btn s"
                    data-act="newtask"
                    data-id="${cal.d}"
                >
                    + Add task on this day
                </button>

            </div>
        `;
    }

    return `
        <h2>Calendar</h2>

        <div class="card row" style="align-items:center">

            <div style="flex:none">

                <button class="btn g s" data-act="cprev">
                    ◀
                </button>

                <button class="btn g s" data-act="ctoday">
                    Today
                </button>

                <button class="btn g s" data-act="cnext">
                    ▶
                </button>

            </div>

            <b style="flex:2">
                ${title}
            </b>

            <div style="flex:none">

                ${['day', 'week', 'month'].map(m => `
                    <button
                        class="btn${cal.mode === m ? '' : ' g'} s"
                        data-act="cmode"
                        data-id="${m}"
                    >
                        ${m[0].toUpperCase() + m.slice(1)}
                    </button>
                `).join(' ')}

            </div>

        </div>

        ${body}
    `;
}


// ==========================================
// NOTES
// ==========================================

function notesView(u) {

    let N = db.notes.filter(n => n.uid === u.id);

    if (nflt.sub !== 'all') {
        N = N.filter(n => n.subject === nflt.sub);
    }

    if (nflt.q) {
        N = N.filter(n =>
            (n.title + n.body)
                .toLowerCase()
                .includes(nflt.q.toLowerCase())
        );
    }

    N.sort((a, b) => b.upd.localeCompare(a.upd));

    return `
        <h2>
            Notes

            <button
                class="btn s"
                data-act="newnote"
                style="float:right"
            >
                + New note
            </button>
        </h2>

        <div class="card row">

            <select data-nflt="sub">
                <option value="all">All subjects</option>
                ${sel(subjects(u), nflt.sub)}
            </select>

            <input
                data-nflt="q"
                placeholder="Search notes…"
                value="${esc(nflt.q)}"
            >

        </div>

        ${N.length
            ? N.map(n => `
                <div class="card">

                    <span class="badge">
                        ${esc(n.subject || 'General')}
                    </span>

                    <b>${esc(n.title)}</b>

                    <div style="white-space:pre-wrap;margin:6px 0">
                        ${esc(n.body)}
                    </div>

                    <span class="mut">
                        ${n.upd.slice(0, 10)}
                    </span>

                    <button
                        class="btn g s"
                        data-act="editnote"
                        data-id="${n.id}"
                    >
                        Edit
                    </button>

                    <button
                        class="btn r s"
                        data-act="delnote"
                        data-id="${n.id}"
                    >
                        Delete
                    </button>

                </div>
            `).join('')

            : '<div class="card mut">No notes yet. Click “+ New note”.</div>'
        }
    `;
}


function noteForm(u, n) {

    n = n || {};

    return `
        <h2>${n.id ? 'Edit' : 'New'} note</h2>

        <form data-form="note">

            <input
                type="hidden"
                name="id"
                value="${n.id || ''}"
            >

            <label>Subject</label>

            <input
                name="subject"
                list="subs"
                value="${esc(n.subject)}"
            >

            <datalist id="subs">
                ${subjects(u).map(s => `
                    <option>${esc(s)}</option>
                `).join('')}
            </datalist>

            <label>Title *</label>

            <input
                name="title"
                required
                value="${esc(n.title)}"
            >

            <label>Note</label>

            <textarea name="body" rows="8">${esc(n.body)}</textarea>

            <br>

            <button class="btn">
                Save note
            </button>

            <button
                class="btn g"
                type="button"
                data-act="close"
            >
                Cancel
            </button>

        </form>
    `;
}


// ==========================================
// TIMETABLE
// ==========================================

function timeView(u) {

    const C = db.classes.filter(c => c.uid === u.id);

    return `
        <h2>Class Timetable</h2>

        <div class="card">

            <h3>Add a class</h3>

            <form data-form="class">

                <div class="row">

                    <div>
                        <label>Subject *</label>
                        <input name="subject" required>
                    </div>

                    <div>
                        <label>Day</label>

                        <select name="day">
                            ${DAYS.map((d, i) => `
                                <option
                                    value="${i}"
                                    ${i === 1 ? 'selected' : ''}
                                >
                                    ${d}
                                </option>
                            `).join('')}
                        </select>
                    </div>

                    <div>
                        <label>Start</label>
                        <input name="start" type="time" required>
                    </div>

                    <div>
                        <label>End</label>
                        <input name="end" type="time" required>
                    </div>

                    <div>
                        <label>Room</label>
                        <input name="room">
                    </div>

                </div>

                <br>

                <button class="btn">
                    Add class
                </button>

            </form>

        </div>

        ${DAYS.map((d, i) => {

            const dayClasses = C
                .filter(c => +c.day === i)
                .sort((a, b) => a.start.localeCompare(b.start));

            return `
                <div class="card">

                    <h3>${d}</h3>

                    ${dayClasses.length
                        ? dayClasses.map(c => `
                            <div class="cls">

                                <b>${c.start}–${c.end}</b>

                                ${esc(c.subject)}

                                ${c.room ? ' · ' + esc(c.room) : ''}

                                <button
                                    class="btn r s"
                                    data-act="delclass"
                                    data-id="${c.id}"
                                    style="float:right"
                                >
                                    Delete
                                </button>

                            </div>
                        `).join('')
                        : '<p class="mut">No classes scheduled.</p>'
                    }

                </div>
            `;
        }).join('')}
    `;
}

// ==========================================
// TIMETABLE
// ==========================================

function timeView(u) {

    const C = db.classes.filter(c => c.uid === u.id);

    return `
        <h2>Class Timetable</h2>

        <div class="card">

            <h3>Add a class</h3>

            <form data-form="class">

                <div class="row">

                    <div>
                        <label>Subject *</label>
                        <input name="subject" required>
                    </div>

                    <div>
                        <label>Day</label>

                        <select name="day">
                            ${DAYS.map((d, i) => `
                                <option
                                    value="${i}"
                                    ${i === 1 ? 'selected' : ''}
                                >
                                    ${d}
                                </option>
                            `).join('')}
                        </select>
                    </div>

                    <div>
                        <label>Start</label>

                        <input
                            type="time"
                            name="start"
                            required
                            value="08:00"
                        >
                    </div>

                    <div>
                        <label>End</label>

                        <input
                            type="time"
                            name="end"
                            required
                            value="09:00"
                        >
                    </div>

                    <div>
                        <label>Room</label>
                        <input name="room">
                    </div>

                </div>

                <br>

                <button class="btn">
                    Add class
                </button>

            </form>

        </div>

        ${[1, 2, 3, 4, 5, 6, 0].map(d => {

            const L = C
                .filter(c => +c.day === d)
                .sort((a, b) => a.start.localeCompare(b.start));

            return L.length
                ? `
                    <div class="card">

                        <h3>${DAYS[d]}</h3>

                        ${L.map(c => `
                            <div class="cls">

                                <b>${c.start}–${c.end}</b>

                                ${esc(c.subject)}

                                ${c.room ? '· ' + esc(c.room) : ''}

                                <button
                                    class="btn r s"
                                    style="float:right"
                                    data-act="delclass"
                                    data-id="${c.id}"
                                >
                                    ✕
                                </button>

                            </div>
                        `).join('')}

                    </div>
                `
                : '';

        }).join('') || '<div class="card mut">No classes yet.</div>'}
    `;
}


// ==========================================
// CLASS BOARD
// ==========================================

function boardView(u) {

    const P = db.posts
        .filter(p => u.role === 'teacher' ? p.uid === u.id : true)
        .sort((a, b) =>
            (b.created || '').localeCompare(a.created || '')
        );

    const form = u.role === 'teacher'
        ? `
            <div class="card">

                <h3>Post to students</h3>

                <form data-form="post">

                    <div class="row">

                        <div>
                            <label>Title *</label>
                            <input name="title" required>
                        </div>

                        <div>
                            <label>Class / Subject *</label>
                            <input name="subject" required>
                        </div>

                    </div>

                    <div class="row">

                        <div>
                            <label>Type</label>

                            <select name="type">
                                <option>Assignment</option>
                                <option>Project deadline</option>
                                <option>Class schedule</option>
                                <option>Announcement</option>
                            </select>
                        </div>

                        <div>
                            <label>Date / deadline</label>
                            <input type="date" name="due">
                        </div>

                        <div>
                            <label>Priority</label>

                            <select name="priority">
                                <option>Medium</option>
                                <option>High</option>
                                <option>Low</option>
                            </select>
                        </div>

                    </div>

                    <label>Details</label>

                    <textarea name="details" rows="3"></textarea>

                    <br>

                    <button class="btn">
                        Post
                    </button>

                </form>

            </div>
        `
        : '';

    return `
        <h2>Class Board</h2>

        ${form}

        ${P.length
            ? P.map(p => {

                const by = db.users.find(x => x.id === p.uid);

                const added = u.role === 'student' &&
                    db.tasks.some(t =>
                        t.uid === u.id && t.postId === p.id
                    );

                return `
                    <div class="card">

                        <span class="badge">
                            ${esc(p.type)}
                        </span>

                        <span class="badge">
                            ${esc(p.subject)}
                        </span>

                        ${p.due
                            ? `<span class="badge p-${p.priority}">${p.due}</span>`
                            : ''
                        }

                        <h3 style="margin-top:6px">
                            ${esc(p.title)}
                        </h3>

                        <div style="white-space:pre-wrap">
                            ${esc(p.details)}
                        </div>

                        <div class="mut">
                            Posted by ${esc(by ? by.name : 'Teacher')}
                        </div>

                        ${u.role === 'student' && p.due
                            ? (
                                added
                                    ? '<span class="mut">✓ Added to your tasks</span>'
                                    : `
                                        <button
                                            class="btn s"
                                            data-act="addpost"
                                            data-id="${p.id}"
                                        >
                                            + Add to my tasks
                                        </button>
                                    `
                            )
                            : ''
                        }

                        ${u.role === 'teacher'
                            ? `
                                <button
                                    class="btn r s"
                                    data-act="delpost"
                                    data-id="${p.id}"
                                >
                                    Delete
                                </button>
                            `
                            : ''
                        }

                    </div>
                `;

            }).join('')

            : '<div class="card mut">Nothing posted yet.</div>'
        }

        <p class="mut">
            Posts are shared between accounts used on this same browser/device.
        </p>
    `;
}


// ==========================================
// ADMIN PANEL
// ==========================================

function adminView() {

    const U = db.users;

    return `
        <h2>Admin Panel</h2>

        <div class="stats">

            <div class="stat">
                <b>${U.filter(x => x.role === 'student').length}</b>
                <span>Students</span>
            </div>

            <div class="stat">
                <b>${U.filter(x => x.role === 'teacher').length}</b>
                <span>Teachers</span>
            </div>

            <div class="stat">
                <b>${db.tasks.length}</b>
                <span>Total tasks</span>
            </div>

            <div class="stat">
                <b>${db.notes.length}</b>
                <span>Total notes</span>
            </div>

        </div>

        <div class="card wrap">

            <h3>User accounts</h3>

            <table>

                <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Actions</th>
                </tr>

                ${U.map(x => `
                    <tr>

                        <td>${esc(x.name)}</td>
                        <td>${esc(x.email)}</td>
                        <td>${x.role}</td>
                        <td>${x.active ? 'Active' : 'Disabled'}</td>

                        <td>

                            ${x.role === 'admin'
                                ? '—'
                                : `
                                    <button
                                        class="btn g s"
                                        data-act="toggle"
                                        data-id="${x.id}"
                                    >
                                        ${x.active ? 'Disable' : 'Enable'}
                                    </button>

                                    <button
                                        class="btn g s"
                                        data-act="reset"
                                        data-id="${x.id}"
                                    >
                                        Reset password
                                    </button>

                                    <button
                                        class="btn r s"
                                        data-act="deluser"
                                        data-id="${x.id}"
                                    >
                                        Delete
                                    </button>
                                `
                            }

                        </td>

                    </tr>
                `).join('')}

            </table>

            <p class="mut">
                Reset password sets it to <b>password123</b>.
            </p>

        </div>

        <div class="card">

            <h3>Maintenance</h3>

            <button class="btn r" data-act="wipe">
                Erase ALL data (keeps admin)
            </button>

        </div>
    `;
}

// ==========================================
// RENDER AND DIALOG FUNCTIONS
// ==========================================

function render() {

    const u = me();

    $('#app').innerHTML = u
        ? shell(u)
        : authView();
}


function ask(msg, fn) {

    pending = fn;

    $('#dlg').innerHTML = `
        <h3>${esc(msg)}</h3>

        <button class="btn r" data-act="yes">
            Yes
        </button>

        <button class="btn g" data-act="close">
            Cancel
        </button>
    `;

    $('#dlg').showModal();
}


function openDlg(h) {
    $('#dlg').innerHTML = h;
    $('#dlg').showModal();
}


function closeDlg() {
    $('#dlg').close();
}


// ==========================================
// USER DATA MANAGEMENT
// ==========================================

function wipeUserData(id) {

    db.tasks = db.tasks.filter(t => t.uid !== id);

    db.notes = db.notes.filter(t => t.uid !== id);

    db.classes = db.classes.filter(t => t.uid !== id);

    db.posts = db.posts.filter(t => t.uid !== id);
}


// ==========================================
// CLICK EVENTS
// ==========================================

document.addEventListener('click', e => {

    const el = e.target.closest('[data-act]');

    if (!el) return;

    const a = el.dataset.act;
    const id = el.dataset.id;
    const u = me();

    if (el.tagName === 'A') {
        e.preventDefault();
    }

    if (['done', 'step'].includes(a)) {

    } else if (el.type === 'checkbox') {

        return;
    }


    switch (a) {

        // ---------- AUTHENTICATION ----------

        case 'swap':

            authMode = authMode === 'login'
                ? 'reg'
                : 'login';

            authErr = '';

            break;


        case 'logout':

            db.session = null;
            view = 'dash';

            break;


        // ---------- NAVIGATION ----------

        case 'nav':

            view = id;

            break;


        // ---------- DIALOG ----------

        case 'close':

            closeDlg();

            return;


        case 'yes':

            if (pending) {
                pending();
            }

            pending = null;

            closeDlg();

            save();
            render();

            return;


        // ---------- NOTIFICATIONS ----------

        case 'notif':

            Notification.requestPermission().then(() => {
                render();
                checkReminders();
            });

            return;


        // ---------- SAMPLE DATA ----------

        case 'sample': {

            const d = n => {
                const x = new Date();

                x.setDate(x.getDate() + n);

                return iso(x);
            };

            [
                [
                    'Math homework ch. 5',
                    'Math',
                    'High',
                    1,
                    ['Problems 1–10', 'Problems 11–20']
                ],
                [
                    'Science presentation',
                    'Science',
                    'High',
                    3,
                    ['Make slides', 'Practice speech']
                ],
                [
                    'English essay draft',
                    'English',
                    'Medium',
                    6,
                    ['Outline', 'Write draft']
                ]

            ].forEach(([title, subject, priority, n, c]) => {

                db.tasks.push({
                    id: uid(),
                    uid: u.id,
                    title,
                    subject,
                    priority,
                    due: d(n),
                    time: '',
                    remind: 2,
                    notes: '',
                    done: false,

                    checklist: c.map(t => ({
                        t,
                        d: false
                    }))
                });

            });

            toast('Sample tasks added');

            break;
        }


        // ---------- TASK ACTIONS ----------

        case 'newtask':

            openDlg(
                taskForm(
                    u,
                    id
                        ? {
                            priority: 'Medium',
                            remind: 1,
                            due: id,
                            checklist: []
                        }
                        : null
                )
            );

            return;


        case 'edittask':

            openDlg(
                taskForm(
                    u,
                    db.tasks.find(t => t.id === id)
                )
            );

            return;


        case 'deltask':

            ask('Delete this task?', () => {

                db.tasks = db.tasks.filter(t => t.id !== id);

            });

            return;


        case 'done': {

            const t = db.tasks.find(t => t.id === id);

            t.done = el.checked;

            if (t.done) {
                t.checklist.forEach(x => x.d = true);
            }

            break;
        }


        case 'step': {

            const t = db.tasks.find(t => t.id === id);

            t.checklist[+el.dataset.i].d = el.checked;

            t.done = t.checklist.every(x => x.d);

            break;
        }


        // ---------- NOTE ACTIONS ----------

        case 'newnote':

            openDlg(noteForm(u));

            return;


        case 'editnote':

            openDlg(
                noteForm(
                    u,
                    db.notes.find(n => n.id === id)
                )
            );

            return;


        case 'delnote':

            ask('Delete this note?', () => {

                db.notes = db.notes.filter(n => n.id !== id);

            });

            return;


        // ---------- TIMETABLE ACTIONS ----------

        case 'delclass':

            db.classes = db.classes.filter(c => c.id !== id);

            break;


        // ---------- CALENDAR ACTIONS ----------

        case 'day':

            cal.d = id;
            cal.mode = 'day';

            break;


        case 'ctoday':

            cal.d = todayS();

            break;


        case 'cmode':

            cal.mode = id;

            break;


        case 'cprev':
        case 'cnext': {

            const s = a === 'cnext' ? 1 : -1;

            const d = parse(cal.d);

            if (cal.mode === 'month') {

                d.setMonth(d.getMonth() + s, 1);

            } else {

                d.setDate(
                    d.getDate() + s * (
                        cal.mode === 'week' ? 7 : 1
                    )
                );

            }

            cal.d = iso(d);

            break;
        }


        // ---------- CLASS BOARD ACTIONS ----------

        case 'addpost': {

            const p = db.posts.find(p => p.id === id);

            db.tasks.push({
                id: uid(),
                uid: u.id,
                postId: p.id,
                title: p.title,
                subject: p.subject,
                priority: p.priority,
                due: p.due,
                time: '',
                remind: 2,
                notes: p.details,
                done: false,
                checklist: []
            });

            toast('Added to your tasks');

            break;
        }


        case 'delpost':

            ask('Delete this post?', () => {

                db.posts = db.posts.filter(p => p.id !== id);

            });

            return;


        // ---------- ADMIN ACTIONS ----------

        case 'toggle': {

            const x = db.users.find(x => x.id === id);

            x.active = !x.active;

            break;
        }


        case 'reset': {

            db.users.find(x => x.id === id).pw =
                hash('password123');

            toast('Password reset to password123');

            break;
        }


        case 'deluser':

            ask('Delete this user and all their data?', () => {

                wipeUserData(id);

                db.users = db.users.filter(x => x.id !== id);

            });

            return;


        case 'wipe':

            ask('Erase ALL users and data?', () => {

                db.users = db.users.filter(
                    x => x.role === 'admin'
                );

                ['tasks', 'notes', 'classes', 'posts'].forEach(k => {
                    db[k] = [];
                });

            });

            return;


        default:

            return;

    }

    save();
    render();

});

// ==========================================
// FILTER CHANGE EVENTS
// ==========================================

document.addEventListener('change', e => {

    const t = e.target;

    if (t.dataset.flt) {

        flt[t.dataset.flt] = t.value;

        render();
    }

    if (t.dataset.nflt) {

        nflt[t.dataset.nflt] = t.value;

        render();
    }

});


// ==========================================
// SEARCH INPUT EVENTS
// ==========================================

document.addEventListener('input', e => {

    const t = e.target;

    if (
        t.tagName === 'INPUT' &&
        (
            t.dataset.flt === 'q' ||
            t.dataset.nflt === 'q'
        )
    ) {

        (t.dataset.flt ? flt : nflt).q = t.value;

        const pos = t.selectionStart;

        render();

        const n = document.querySelector(
            t.dataset.flt
                ? '[data-flt=q]'
                : '[data-nflt=q]'
        );

        n.focus();

        n.setSelectionRange(pos, pos);

    }

});


// ==========================================
// FORM SUBMISSION EVENTS
// ==========================================

document.addEventListener('submit', e => {

    e.preventDefault();

    const f = e.target.dataset.form;

    if (!f) return;

    const v = Object.fromEntries(
        new FormData(e.target)
    );

    const u = me();


    // ---------- LOGIN ----------

    if (f === 'login') {

        const x = db.users.find(
            x => x.email === v.email.trim().toLowerCase()
        );

        if (!x || x.pw !== hash(v.pw)) {

            authErr = 'Wrong email or password.';

        } else if (!x.active) {

            authErr = 'This account is disabled. Contact the administrator.';

        } else {

            db.session = x.id;

            authErr = '';

            view = x.role === 'student'
                ? 'dash'
                : x.role === 'teacher'
                    ? 'board'
                    : 'admin';

        }

    }


    // ---------- REGISTRATION ----------

    else if (f === 'reg') {

        const em = v.email.trim().toLowerCase();

        if (db.users.some(x => x.email === em)) {

            authErr = 'That email is already registered.';

        } else if (v.pw.length < 6) {

            authErr = 'Password must be at least 6 characters.';

        } else {

            const x = {
                id: uid(),
                name: v.name.trim(),
                email: em,
                pw: hash(v.pw),
                role: v.role === 'teacher'
                    ? 'teacher'
                    : 'student',
                active: true
            };

            db.users.push(x);

            db.session = x.id;

            authErr = '';

            view = x.role === 'student'
                ? 'dash'
                : 'board';

        }

    }


    // ---------- SAVE TASK ----------

    else if (f === 'task') {

        const old = db.tasks.find(t => t.id === v.id);

        const lines = v.checklist
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean);

        const cl = lines.map(t => ({
            t,
            d: !!(
                old &&
                old.checklist.find(x => x.t === t && x.d)
            )
        }));

        const o = {
            title: v.title.trim(),
            subject: v.subject.trim(),
            priority: v.priority,
            due: v.due,
            time: v.time,
            remind: +v.remind,
            notes: v.notes.trim(),
            checklist: cl
        };

        if (old) {

            Object.assign(old, o);

        } else {

            db.tasks.push({
                id: uid(),
                uid: u.id,
                done: false,
                ...o
            });

        }

        closeDlg();

        toast('Task saved');

    }


    // ---------- SAVE NOTE ----------

    else if (f === 'note') {

        const old = db.notes.find(n => n.id === v.id);

        const o = {
            subject: v.subject.trim(),
            title: v.title.trim(),
            body: v.body,
            upd: new Date().toISOString()
        };

        if (old) {

            Object.assign(old, o);

        } else {

            db.notes.push({
                id: uid(),
                uid: u.id,
                ...o
            });

        }

        closeDlg();

        toast('Note saved');

    }


    // ---------- SAVE CLASS ----------

    else if (f === 'class') {

        if (v.end <= v.start) {

            toast('End time must be after start time');

            return;
        }

        db.classes.push({
            id: uid(),
            uid: u.id,
            subject: v.subject.trim(),
            day: +v.day,
            start: v.start,
            end: v.end,
            room: v.room.trim()
        });

        toast('Class added');

    }


    // ---------- CREATE CLASS BOARD POST ----------

    else if (f === 'post') {

        db.posts.push({
            id: uid(),
            uid: u.id,
            created: new Date().toISOString(),
            title: v.title.trim(),
            subject: v.subject.trim(),
            type: v.type,
            due: v.due,
            priority: v.priority,
            details: v.details
        });

        toast('Posted to students');

    }


    save();
    render();

});


// ==========================================
// INITIALIZE APPLICATION
// ==========================================

render();

checkReminders();
