// ==========================================
// TASKFLOW PRO - QUẢN LÝ CÔNG VIỆC
// ==========================================

// >>> DÁN GOOGLE CLIENT ID CỦA BẠN VÀO ĐÂY <<<
const GOOGLE_CLIENT_ID = "817032443712-r5hv7fo90qg9aeqeqrv19m1j66rpq0ba.apps.googleusercontent.com";

const DB = {
    users: "tf_users",
    tasks: "tf_tasks",
    projects: "tf_projects",
    current: "tf_current",
    notifications: "tf_notifications"
};

let users = read(DB.users, []);
let tasks = read(DB.tasks, []);
let projects = read(DB.projects, []);
let notifications = read(DB.notifications, []);

let currentUser = localStorage.getItem(DB.current) || "";
let authMode = "login";
let editingId = null;
let activeDetailId = null;
let activeProjectId = null;
let calendarDate = new Date();
let calSelected = null;
let chart = null;

function read(key, fallback) {
    try {
        const data = JSON.parse(localStorage.getItem(key));
        return data ?? fallback;
    } catch {
        return fallback;
    }
}

function persist() {
    localStorage.setItem(DB.users, JSON.stringify(users));
    localStorage.setItem(DB.tasks, JSON.stringify(tasks));
    localStorage.setItem(DB.projects, JSON.stringify(projects));
    localStorage.setItem(DB.notifications, JSON.stringify(notifications));
}

function uid() {
    return Date.now() + Math.floor(Math.random() * 100000);
}

function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function dateToday() {
    return localDate(new Date());
}

function localDate(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDate(date) {
    if (!date) return "Chưa đặt";
    const parts = date.split("-");
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function myTasks() {
    return tasks.filter(t =>
        t.owner === currentUser || t.assignee === currentUser
    );
}

function myProjects() {
    return projects.filter(p =>
        p.owner === currentUser ||
        (p.members || []).includes(currentUser)
    );
}

function isProjectMember(project, username) {
    return project &&
        (project.owner === username ||
         (project.members || []).includes(username));
}

function findTask(id) {
    return tasks.find(t => t.id === Number(id));
}

function findProject(id) {
    return projects.find(p => p.id === Number(id));
}

function projectTitle(id) {
    const p = findProject(id);
    return p ? p.name : "Cá nhân";
}

function canManageTask(task) {
    return task && (task.owner === currentUser || task.assignee === currentUser);
}

// ==========================================
// ĐĂNG NHẬP / ĐĂNG KÝ
// ==========================================

function setAuthMode(mode) {
    authMode = mode;
    document.getElementById("authSubmit").textContent =
        mode === "login" ? "Đăng nhập" : "Tạo tài khoản";

    document.getElementById("tabLogin")?.classList.toggle("active", mode === "login");
    document.getElementById("tabRegister")?.classList.toggle("active", mode === "register");

    document.getElementById("authTitle").textContent = mode === "login" ? "Đăng nhập" : "Tạo tài khoản";
    document.getElementById("authSub").textContent = mode === "login"
        ? "Chào mừng quay lại. Nhập tài khoản để tiếp tục."
        : "Tài khoản được lưu trên trình duyệt này.";
    document.getElementById("authPass").autocomplete = mode === "login" ? "current-password" : "new-password";
    const error = document.getElementById("authError");
    error.style.color = "";
    error.textContent = "";
}

function togglePass() {
    const input = document.getElementById("authPass");
    const btn = document.querySelector(".pass-toggle");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "Ẩn" : "Hiện";
    btn.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
    btn.setAttribute("aria-pressed", show);
}

function authenticate() {
    const name = document.getElementById("authName").value.trim();
    const pass = document.getElementById("authPass").value;
    const error = document.getElementById("authError");

    error.style.color = "";
    error.textContent = "";

    if (name.length < 3 || pass.length < 4) {
        error.textContent = "Tên tài khoản cần ít nhất 3 ký tự, mật khẩu ít nhất 4 ký tự.";
        return;
    }

    if (authMode === "register") {
        if (users.some(u => u.name.toLowerCase() === name.toLowerCase())) {
            error.textContent = "Tên tài khoản đã tồn tại.";
            return;
        }

        users.push({ name, pass });
        persist();

        setAuthMode("login");
        error.style.color = "var(--green)";
        error.textContent = "Đăng ký thành công! Hãy đăng nhập.";
        return;
    }

    const user = users.find(u => u.name === name && u.pass === pass);

    if (!user) {
        error.textContent = "Tên tài khoản hoặc mật khẩu không đúng.";
        return;
    }

    currentUser = name;
    localStorage.setItem(DB.current, name);
    startApp();
}

// ------------------------------------------
// Đăng nhập bằng Google (Google Identity Services)
// Bấm nút -> mở cửa sổ Google -> chọn tài khoản -> quay lại app
// ------------------------------------------
let googleTokenClient = null;

function loginWithGoogle() {
    const error = document.getElementById("authError");
    const btn = document.getElementById("googleLogin");
    error.style.color = "";
    error.textContent = "";

    if (GOOGLE_CLIENT_ID.startsWith("YOUR_CLIENT_ID")) {
        error.textContent = "Chưa cấu hình GOOGLE_CLIENT_ID trong script.js.";
        return;
    }

    if (location.protocol === "file:") {
        error.textContent = "Google không hoạt động khi mở file trực tiếp. Hãy chạy qua http://localhost.";
        return;
    }

    if (!window.google || !google.accounts || !google.accounts.oauth2) {
        error.textContent = "Chưa tải được dịch vụ Google. Kiểm tra kết nối mạng rồi thử lại.";
        return;
    }

    if (!googleTokenClient) {
        googleTokenClient = google.accounts.oauth2.initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: "openid email profile",
            callback: handleGoogleToken,
            error_callback: err => {
                btn.disabled = false;
                if (err && err.type === "popup_closed") return;
                error.textContent = "Không thể đăng nhập bằng Google. Vui lòng thử lại.";
            }
        });
    }

    btn.disabled = true;
    // select_account: luôn hiện màn hình chọn tài khoản Google
    googleTokenClient.requestAccessToken({ prompt: "select_account" });
}

async function handleGoogleToken(response) {
    const error = document.getElementById("authError");
    const btn = document.getElementById("googleLogin");

    try {
        if (!response || response.error || !response.access_token) {
            throw new Error(response?.error || "no_token");
        }

        const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: "Bearer " + response.access_token }
        });
        if (!res.ok) throw new Error("userinfo_failed");

        const info = await res.json();
        if (!info.sub || !info.email) throw new Error("invalid_profile");

        let user = users.find(u => u.googleId === info.sub);

        if (!user) {
            // Dùng email làm tên tài khoản; tránh trùng với tài khoản thường đã có
            let name = info.email;
            if (users.some(u => u.name.toLowerCase() === name.toLowerCase())) {
                name = info.email + " (Google)";
            }
            user = {
                name,
                googleId: info.sub,
                email: info.email,
                provider: "google"
            };
            users.push(user);
        }

        user.displayName = info.name || user.name;
        user.picture = info.picture || "";
        persist();

        currentUser = user.name;
        localStorage.setItem(DB.current, user.name);
        startApp();
    } catch (e) {
        error.textContent = "Đăng nhập Google thất bại. Vui lòng thử lại.";
    } finally {
        btn.disabled = false;
    }
}

function logout() {
    if (!confirm("Bạn muốn đăng xuất?")) return;
    currentUser = "";
    localStorage.removeItem(DB.current);
    document.getElementById("app").hidden = true;
    document.getElementById("authScreen").style.display = "flex";
}

function startApp() {
    document.getElementById("authScreen").style.display = "none";
    document.getElementById("app").hidden = false;

    const me = users.find(u => u.name === currentUser);
    const avatarEl = document.getElementById("userAvatar");

    document.getElementById("userName").textContent =
        (me && me.displayName) || currentUser;
    avatarEl.textContent = currentUser.charAt(0).toUpperCase();

    if (me && me.picture) {
        avatarEl.style.backgroundImage = `url("${me.picture}")`;
        avatarEl.classList.add("has-photo");
    } else {
        avatarEl.style.backgroundImage = "";
        avatarEl.classList.remove("has-photo");
    }

    document.getElementById("accountInfo").textContent =
        "Tài khoản đang đăng nhập: " + currentUser;

    checkNotifications();
    updateNoticeCount();
    showPage("dashboard");
    maybeStartTour();
}

// ==========================================
// ĐIỀU HƯỚNG
// ==========================================

function showPage(page) {
    document.querySelectorAll(".page").forEach(p => {
        p.hidden = p.id !== page;
    });

    document.querySelectorAll(".nav").forEach(b => {
        b.classList.toggle("active", b.dataset.page === page);
    });

    const names = {
        dashboard: "Tổng quan",
        board: "Kanban",
        list: "Danh sách",
        calendar: "Lịch",
        projects: "Dự án",
        notifications: "Thông báo",
        settings: "Cài đặt"
    };

    document.getElementById("pageName").textContent = names[page] || "";

    const activeNav = document.querySelector(".nav.active");
    if (activeNav && activeNav.scrollIntoView) activeNav.scrollIntoView({ block: "nearest", inline: "nearest" });

    if (page === "dashboard") renderDashboard();
    if (page === "board") {
        updateBoardProjects();
        renderBoard();
    }
    if (page === "list") renderList();
    if (page === "calendar") renderCalendar();
    if (page === "projects") renderProjects();
    if (page === "notifications") renderNotifications();
}

document.querySelectorAll(".nav").forEach(button => {
    button.addEventListener("click", () => {
        showPage(button.dataset.page);
    });
});

// ==========================================
// TẠO VÀ CHỈNH SỬA CÔNG VIỆC
// ==========================================

function openTask(id = null) {
    editingId = id;

    document.getElementById("taskModalTitle").textContent =
        id ? "Chỉnh sửa công việc" : "Tạo công việc mới";

    const task = id ? findTask(id) : null;

    if (id && (!task || task.owner !== currentUser)) {
        alert("Bạn không có quyền chỉnh sửa công việc này.");
        return;
    }

    const projectSelect = document.getElementById("fProject");
    const memberSelect = document.getElementById("fAssignee");

    projectSelect.innerHTML =
        '<option value="">Công việc cá nhân</option>' +
        myProjects().map(p =>
            `<option value="${p.id}">${esc(p.name)}</option>`
        ).join("");

    memberSelect.innerHTML =
        `<option value="${esc(currentUser)}">${esc(currentUser)}</option>` +
        users.filter(u => u.name !== currentUser).map(u =>
            `<option value="${esc(u.name)}">${esc(u.name)}</option>`
        ).join("");

    document.getElementById("fTitle").value = task?.title || "";
    document.getElementById("fDesc").value = task?.desc || "";
    document.getElementById("fProject").value = task?.projectId || "";
    document.getElementById("fAssignee").value = task?.assignee || currentUser;
    document.getElementById("fStatus").value = task?.status || "todo";
    document.getElementById("fPriority").value = task?.priority || "Trung bình";
    document.getElementById("fStart").value = task?.start || "";
    document.getElementById("fDue").value = task?.due || "";
    document.getElementById("fLabels").value =
        (task?.labels || []).join(", ");

    document.getElementById("taskModal").classList.add("show");
}

function closeTask() {
    document.getElementById("taskModal").classList.remove("show");
}

function saveTask() {
    const title = document.getElementById("fTitle").value.trim();
    const rawProjectId = document.getElementById("fProject").value;
    const projectId = rawProjectId ? Number(rawProjectId) : null;
    const assignee = document.getElementById("fAssignee").value;

    if (!title) {
        alert("Vui lòng nhập tên công việc.");
        return;
    }

    if (projectId) {
        const project = findProject(projectId);

        if (!isProjectMember(project, currentUser) ||
            !isProjectMember(project, assignee)) {
            alert("Người phụ trách phải là thành viên của dự án.");
            return;
        }
    }

    const start = document.getElementById("fStart").value;
    const due = document.getElementById("fDue").value;

    if (start && due && due < start) {
        alert("Ngày kết thúc không được trước ngày bắt đầu.");
        return;
    }

    const data = {
        title,
        desc: document.getElementById("fDesc").value.trim(),
        projectId,
        assignee,
        status: document.getElementById("fStatus").value,
        priority: document.getElementById("fPriority").value,
        start,
        due,
        labels: document.getElementById("fLabels").value
            .split(",").map(x => x.trim()).filter(Boolean)
    };

    if (editingId) {
        const task = findTask(editingId);
        if (!task || task.owner !== currentUser) return;

        const oldAssignee = task.assignee;
        Object.assign(task, data);

        if (oldAssignee !== assignee && assignee !== currentUser) {
            addNotification(assignee, "Được phân công công việc",
                `Bạn được giao công việc: ${title}`, task.id);
        }
        addActivity(task, "Cập nhật thông tin công việc");
    } else {
        const task = {
            id: uid(),
            owner: currentUser,
            createdAt: new Date().toISOString(),
            checklist: [],
            comments: [],
            activity: [],
            ...data
        };

        tasks.push(task);
        addActivity(task, "Tạo công việc mới");

        if (assignee !== currentUser) {
            addNotification(assignee, "Công việc mới",
                `Bạn được giao: ${title}`, task.id);
        }
    }

    persist();
    closeTask();
    refreshViews();
}

function editTask(id) {
    openTask(id);
}

function deleteTask(id) {
    const task = findTask(id);

    if (!task || task.owner !== currentUser) {
        alert("Bạn không có quyền xóa công việc này.");
        return;
    }

    if (!confirm(`Xóa công việc "${task.title}"?`)) return;

    tasks = tasks.filter(t => t.id !== Number(id));
    persist();
    refreshViews();
}

function updateStatus(id, status) {
    const task = findTask(id);
    if (!canManageTask(task)) return;

    task.status = status;
    addActivity(task, "Đổi trạng thái thành " + statusText(status));

    persist();
    refreshViews();
}

function statusText(status) {
    return {
        todo: "Chưa làm",
        doing: "Đang làm",
        done: "Hoàn thành"
    }[status] || status;
}

function refreshViews() {
    checkNotifications();
    updateNoticeCount();

    const current = document.querySelector(".page:not([hidden])");
    if (current) showPage(current.id);
}

// ==========================================
// HIỂN THỊ THẺ CÔNG VIỆC
// ==========================================

function taskCard(t) {
    const checklist = t.checklist || [];
    const completed = checklist.filter(x => x.done).length;
    const progress = checklist.length ? Math.round((completed / checklist.length) * 100) : 0;

    return `
    <article class="task-card" draggable="true"
        ondragstart="dragStart(event,${t.id})"
        onclick="openDetail(${t.id})">

        <div>
            ${(t.labels || []).map(x =>
                `<span class="label-chip">${esc(x)}</span>`
            ).join("")}
        </div>

        <h4>${esc(t.title)}</h4>
        <p>${esc(t.desc || "Không có mô tả")}</p>

        ${checklist.length ? `
        <div class="card-progress" title="${completed}/${checklist.length} hoàn thành">
            <span style="width:${progress}%"></span>
        </div>` : ""}

        <div class="task-meta">
            <span class="priority priority-${t.priority.replace(" ", "-")}">
                ${esc(t.priority)}
            </span>
            <span>@${esc(t.assignee)}</span>
        </div>
        <select class="move" aria-label="Chuyển trạng thái" onclick="event.stopPropagation()" onchange="updateStatus(${t.id},this.value)">
            ${["todo","doing","done"].map(k=>`<option value="${k}"${k===t.status?" selected":""}>${statusText(k)}</option>`).join("")}
        </select>

        <div class="task-meta">
            <span>Hạn ${formatDate(t.due)}</span>
            <span>Việc con ${completed}/${checklist.length}</span>
        </div>
    </article>`;
}

// ==========================================
// KANBAN KÉO THẢ
// ==========================================

const columns = [
    { id: "todo", title: "Chưa làm" },
    { id: "doing", title: "Đang làm" },
    { id: "done", title: "Hoàn thành" }
];

function updateBoardProjects() {
    const select = document.getElementById("boardProject");
    const old = select.value;

    select.innerHTML = '<option value="all">Tất cả dự án</option>' +
        myProjects().map(p =>
            `<option value="${p.id}">${esc(p.name)}</option>`
        ).join("");

    select.value = old || "all";
}

function renderBoard() {
    const keyword = document.getElementById("boardSearch").value.toLowerCase();
    const project = document.getElementById("boardProject").value;

    const list = myTasks().filter(t =>
        t.title.toLowerCase().includes(keyword) &&
        (project === "all" || String(t.projectId) === project)
    );

    document.getElementById("kanban").innerHTML =
        columns.map(col => {
            const items = list.filter(t => t.status === col.id);

            return `
            <div class="kanban-column col-${col.id}">
                <div class="column-title">
                    <span class="col-label"><i class="col-dot"></i> ${col.title}</span>
                    <span class="col-count">${items.length}</span>
                </div>

                <div class="drop-zone"
                    data-status="${col.id}"
                    ondragover="allowDrop(event)"
                    ondragleave="leaveDrop(event)"
                    ondrop="dropTask(event,'${col.id}')">

                    ${items.map(taskCard).join("") ||
                        '<p class="muted" style="text-align:center;padding:24px 0">Kéo thả công việc vào đây</p>'}
                </div>
            </div>`;
        }).join("");
}

let draggedTaskId = null;

function dragStart(event, id) {
    draggedTaskId = id;
    event.dataTransfer.setData("text/plain", String(id));
    event.dataTransfer.effectAllowed = "move";
}

function allowDrop(event) {
    event.preventDefault();
    event.currentTarget.classList.add("drag-over");
}

function leaveDrop(event) {
    event.currentTarget.classList.remove("drag-over");
}

function dropTask(event, status) {
    event.preventDefault();
    event.currentTarget.classList.remove("drag-over");

    const id = Number(event.dataTransfer.getData("text/plain")) ||
        draggedTaskId;

    const task = findTask(id);

    if (canManageTask(task)) {
        updateStatus(id, status);
    }
}

// ==========================================
// DANH SÁCH VÀ BỘ LỌC
// ==========================================

function renderList() {
    const keyword = document.getElementById("listSearch").value.toLowerCase();
    const status = document.getElementById("listStatus").value;
    const priority = document.getElementById("listPriority").value;
    const sort = document.getElementById("listSort").value;

    let list = myTasks().filter(t =>
        t.title.toLowerCase().includes(keyword) &&
        (status === "all" || t.status === status) &&
        (priority === "all" || t.priority === priority)
    );

    if (sort === "date") {
        list.sort((a, b) =>
            (a.due || "9999").localeCompare(b.due || "9999")
        );
    } else if (sort === "priority") {
        const order = { Cao: 1, "Trung bình": 2, Thấp: 3 };
        list.sort((a, b) => (order[a.priority] || 9) - (order[b.priority] || 9));
    } else {
        list.sort((a, b) => b.id - a.id);
    }

    const todayStr = dateToday();
    document.getElementById("taskTable").innerHTML =
        list.map(t => {
            const late = t.status !== "done" && t.due && t.due < todayStr;
            return `
        <tr onclick="openDetail(${t.id})" style="cursor:pointer">
            <td class="c-title"><b>${esc(t.title)}</b></td>
            <td class="c-project">${esc(projectTitle(t.projectId))}</td>
            <td class="c-assignee">@${esc(t.assignee)}</td>
            <td class="c-priority"><span class="priority priority-${t.priority.replace(" ", "-")}">${esc(t.priority)}</span></td>
            <td class="c-due${late ? " late" : ""}">${late ? "Quá hạn · " : ""}${formatDate(t.due)}</td>
            <td class="c-status"><span class="status-badge"><i class="sd sd-${t.status}"></i>${statusText(t.status)}</span></td>
            <td class="c-actions">${t.owner === currentUser
                ? `<button onclick="event.stopPropagation();editTask(${t.id})">Sửa</button><button class="del" onclick="event.stopPropagation();deleteTask(${t.id})">Xóa</button>`
                : ""}</td>
        </tr>
        `;
        }).join("") ||
        '<tr><td colspan="7" class="muted" style="text-align:center;padding:24px">Không có công việc phù hợp.</td></tr>';
}

// ==========================================
// DASHBOARD VÀ BIỂU ĐỒ
// ==========================================

function renderDashboard() {
    const list = myTasks();

    const total = list.length;
    const todo = list.filter(t => t.status === "todo").length;
    const doing = list.filter(t => t.status === "doing").length;
    const done = list.filter(t => t.status === "done").length;

    document.getElementById("statTodo").textContent = todo;
    document.getElementById("statDoing").textContent = doing;
    document.getElementById("statDone").textContent = done;

    const percent = total ? Math.round(done / total * 100) : 0;
    const a = total ? todo / total * 100 : 0;
    const b = total ? (todo + doing) / total * 100 : 0;

    document.getElementById("progressPercent").textContent = percent + "%";
    document.getElementById("progressText").textContent =
        total ? `${done} / ${total} công việc` : "Chưa có công việc";
    document.getElementById("donut").style.background = total
        ? `conic-gradient(var(--line-strong) 0 ${a}%, var(--accent) ${a}% ${b}%, var(--green) ${b}% 100%)`
        : "var(--line)";

    document.getElementById("recentTasks").innerHTML =
        list.slice().sort((a, b) => b.id - a.id)
            .slice(0, 5).map(t => `
            <div class="notification" onclick="openDetail(${t.id})">
                <div>
                    <b>${esc(t.title)}</b>
                    <p>${esc(projectTitle(t.projectId))} · @${esc(t.assignee)}</p>
                </div>
                <span class="status-badge"><i class="sd sd-${t.status}"></i>${statusText(t.status)}</span>
            </div>
            `).join("") || '<p class="muted" style="padding:12px 0">Chưa có công việc nào.</p>';
}

// ==========================================
// LỊCH CÔNG VIỆC
// ==========================================

function moveMonth(direction) {
    calendarDate.setDate(1);
    calendarDate.setMonth(calendarDate.getMonth() + direction);
    calSelected = null;
    renderCalendar();
}

function renderCalendar() {
    const grid = document.getElementById("calendarGrid");
    const monthLabel = document.getElementById("calendarMonth");

    if (!grid || !monthLabel) return;

    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();

    monthLabel.textContent = `Tháng ${month + 1} / ${year}`;

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4",
                      "Thứ 5", "Thứ 6", "Thứ 7", "CN"];

    let html = weekdays.map(day =>
        `<div class="calendar-cell head">${day}</div>`
    ).join("");

    const startOffset = (firstDay.getDay() + 6) % 7;
    const userTasks = myTasks();
    const today = dateToday();
    const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    const selected = calSelected && calSelected.startsWith(monthKey)
        ? calSelected
        : (today.startsWith(monthKey) ? today : `${monthKey}-01`);

    for (let i = 0; i < startOffset; i++) {
        html += `<div class="calendar-cell other-month"></div>`;
    }

    for (let day = 1; day <= lastDay.getDate(); day++) {
        const date = [
            year,
            String(month + 1).padStart(2, "0"),
            String(day).padStart(2, "0")
        ].join("-");

        const dayTasks = userTasks.filter(t => t.due === date);

        const taskHTML = dayTasks.slice(0, 3).map(t => `
            <div class="calendar-task"
                 onclick="event.stopPropagation(); openDetail(${t.id})">
                ${esc(t.title)}
            </div>
        `).join("");

        const more = dayTasks.length > 3
            ? `<div class="calendar-more">+${dayTasks.length - 3} việc khác</div>`
            : "";

        html += `
            <div class="calendar-cell ${date === today ? "today" : ""} ${date === selected ? "selected" : ""}"
                 role="button" tabindex="0" aria-label="Ngày ${day}, ${dayTasks.length} công việc"
                 onclick="selectDay('${date}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectDay('${date}')}">
                <div class="day-number">${day}</div>
                <div class="dots">${dayTasks.slice(0, 3).map(t => `<i class="dot dot-${t.status}"></i>`).join("")}</div><span class="wd">${["Chủ nhật","Thứ 2","Thứ 3","Thứ 4","Thứ 5","Thứ 6","Thứ 7"][new Date(date + "T00:00:00").getDay()]}</span>
                ${taskHTML}
                ${more}
                ${dayTasks.length === 0
                    ? `<div class="calendar-empty">Trống</div>`
                    : ""}
            </div>
        `;
    }

    const pad = (7 - ((startOffset + lastDay.getDate()) % 7)) % 7;
    for (let i = 0; i < pad; i++) {
        html += `<div class="calendar-cell other-month"></div>`;
    }

    grid.innerHTML = html;
    renderDayDetail(selected);
}

// ==========================================
// QUẢN LÝ DỰ ÁN VÀ THÀNH VIÊN
// ==========================================

function createProject() {
    const name = document.getElementById("projectName").value.trim();
    const desc = document.getElementById("projectDesc").value.trim();

    if (!name) return alert("Hãy nhập tên dự án.");

    projects.push({
        id: uid(),
        name,
        desc,
        owner: currentUser,
        members: [currentUser],
        createdAt: new Date().toISOString()
    });

    document.getElementById("projectName").value = "";
    document.getElementById("projectDesc").value = "";

    persist();
    renderProjects();
}

function renderProjects() {
    const initial = name => esc(String(name).slice(0, 1).toUpperCase());

    document.getElementById("projectList").innerHTML =
        myProjects().map(p => {
            const list = tasks.filter(t => Number(t.projectId) === p.id);
            const done = list.filter(t => t.status === "done").length;
            const pct = list.length ? Math.round(done / list.length * 100) : 0;
            const members = p.members || [];
            const avatars = members.slice(0, 4).map(m => `<i class="mini-av" title="${esc(m)}">${initial(m)}</i>`).join("")
                + (members.length > 4 ? `<i class="mini-av more">+${members.length - 4}</i>` : "");

            return `
            <div class="project-card">
                <h3>${esc(p.name)}</h3>
                <p class="pdesc">${esc(p.desc || "Chưa có mô tả")}</p>
                <div class="card-progress"><span style="width:${pct}%"></span></div>
                <p class="pmeta">${list.length ? `${done}/${list.length} công việc hoàn thành` : "Chưa có công việc"}</p>
                <div class="pmembers">${avatars}<span class="pmeta">${members.length} thành viên</span></div>
                <p class="pmeta">Quản lý: <b>@${esc(p.owner)}</b></p>
                <div class="pactions">
                    <button class="btn" onclick="openMember(${p.id})">Thêm thành viên</button>
                    ${p.owner === currentUser ?
                        `<button class="btn danger" onclick="deleteProject(${p.id})">Xóa</button>` : ""}
                </div>
            </div>`;
        }).join("") ||
        `<div class="empty-state"><h4>Chưa có dự án nào</h4><p>Tạo dự án đầu tiên ở khung phía trên để nhóm công việc và mời thành viên.</p></div>`;

    document.getElementById("memberList").innerHTML =
        users.map(u => {
            const shared = projects.filter(p => (p.members || []).includes(u.name) && (p.members || []).includes(currentUser)).length;
            const tag = u.name === currentUser ? "Bạn" : (shared ? `Chung ${shared} dự án` : "Chưa chung dự án");
            return `
        <div class="member-row">
            <span class="member-name"><i class="mini-av solo">${initial(u.name)}</i><b>${esc(u.name)}</b></span>
            <span class="status-badge">${tag}</span>
        </div>`;
        }).join("");
}

function deleteProject(id) {
    const project = findProject(id);

    if (!project || project.owner !== currentUser) return;
    if (!confirm("Xóa dự án? Các công việc sẽ chuyển về cá nhân.")) return;

    tasks.forEach(t => {
        if (Number(t.projectId) === project.id) t.projectId = null;
    });

    projects = projects.filter(p => p.id !== project.id);
    persist();
    renderProjects();
}

function openMember(id) {
    const project = findProject(id);

    if (!project || project.owner !== currentUser) {
        alert("Chỉ chủ dự án mới có quyền thêm thành viên.");
        return;
    }

    activeProjectId = id;
    document.getElementById("newMember").value = "";
    document.getElementById("memberModal").classList.add("show");
}

function closeMember() {
    document.getElementById("memberModal").classList.remove("show");
}

function addMember() {
    const name = document.getElementById("newMember").value.trim();
    const project = findProject(activeProjectId);

    if (!project || project.owner !== currentUser) return;
    if (!users.some(u => u.name === name)) {
        alert("Tài khoản chưa được đăng ký.");
        return;
    }

    if (project.members.includes(name)) {
        alert("Thành viên đã có trong dự án.");
        return;
    }

    project.members.push(name);

    addNotification(name, "Được mời tham gia dự án",
        `Bạn đã được thêm vào dự án ${project.name}`, null);

    persist();
    closeMember();
    renderProjects();
}

// ==========================================
// CHI TIẾT - CHECKLIST - BÌNH LUẬN
// ==========================================

function openDetail(id) {
    const t = findTask(id);
    if (!t) return;

    activeDetailId = t.id;

    const checklist = t.checklist || [];
    const completed = checklist.filter(x => x.done).length;
    const editable = canManageTask(t);

    document.getElementById("detailContent").innerHTML = `
        <h2>${esc(t.title)}</h2>
        <p class="muted" style="margin-top:4px">${esc(t.desc || "Không có mô tả")}</p>

        <div class="detail-section">
            <div class="detail-item">Dự án: <b>${esc(projectTitle(t.projectId))}</b></div>
            <div class="detail-item">Người phụ trách: <b>@${esc(t.assignee)}</b></div>
            <div class="detail-item">Trạng thái: <span class="status-badge">${statusText(t.status)}</span></div>
            <div class="detail-item">Ưu tiên: <span class="priority priority-${t.priority.replace(" ", "-")}">${esc(t.priority)}</span></div>
            <div class="detail-item">Thời hạn: <b>${formatDate(t.due)}</b></div>
        </div>

        <div class="detail-section">
            <h3>Checklist (${completed}/${checklist.length})</h3>
            <div id="checklistItems">
                ${checklist.map((item, index) => `
                    <div class="detail-item">
                        <input type="checkbox" ${item.done ? "checked" : ""}
                            ${editable ? "" : "disabled"}
                            onchange="toggleChecklist(${index},this.checked)">
                        <span style="${item.done ? "text-decoration:line-through;opacity:0.6" : ""}">${esc(item.text)}</span>
                        ${editable ? `<button onclick="removeChecklist(${index})">✕</button>` : ""}
                    </div>
                `).join("")}
            </div>
            ${editable ? `
            <div class="inline-form">
                <input id="newChecklist" placeholder="Thêm công việc con..."
                       onkeydown="if(event.key==='Enter') addChecklist()">
                <button class="btn" onclick="addChecklist()">Thêm</button>
            </div>` : ""}
        </div>

        <div class="detail-section">
            <h3>Bình luận</h3>
            <div id="comments">
                ${(t.comments || []).map(c => `
                    <div class="comment">
                        <b>@${esc(c.user)}</b>
                        <p>${esc(c.text)}</p>
                        <small>${esc(c.time)}</small>
                    </div>
                `).join("") || '<p class="muted">Chưa có bình luận.</p>'}
            </div>
            <textarea id="commentText" rows="2" placeholder="Viết bình luận..."></textarea>
            <button class="btn" onclick="addComment()">Gửi bình luận</button>
        </div>

        <div class="detail-section">
            <h3>Lịch sử hoạt động</h3>
            ${(t.activity || []).slice().reverse().map(a => `
                <div class="detail-item">
                    <span><b>@${esc(a.user)}</b>: ${esc(a.text)} <small class="muted">(${esc(a.time)})</small></span>
                </div>
            `).join("") || '<p class="muted">Chưa có hoạt động.</p>'}
        </div>

        <div class="modal-footer">
            ${t.owner === currentUser ?
                `<button class="btn primary" onclick="closeDetail();editTask(${t.id})">Chỉnh sửa</button>` : ""}
            <button class="btn" onclick="closeDetail()">Đóng</button>
        </div>
    `;

    document.getElementById("detailModal").classList.add("show");
}

function closeDetail() {
    document.getElementById("detailModal").classList.remove("show");
    activeDetailId = null;
    refreshViews();
}

function addActivity(task, text) {
    if (!task.activity) task.activity = [];

    task.activity.push({
        user: currentUser,
        text,
        time: new Date().toLocaleString("vi-VN")
    });
}

function toggleChecklist(index, checked) {
    const t = findTask(activeDetailId);
    if (!canManageTask(t)) return;

    t.checklist[index].done = checked;
    addActivity(t, "Cập nhật checklist");
    persist();
    openDetail(t.id);
}

function addChecklist() {
    const t = findTask(activeDetailId);
    const input = document.getElementById("newChecklist");
    const text = input.value.trim();

    if (!canManageTask(t) || !text) return;

    if (!t.checklist) t.checklist = [];

    t.checklist.push({ text, done: false });
    addActivity(t, "Thêm công việc con");
    persist();
    openDetail(t.id);
}

function removeChecklist(index) {
    const t = findTask(activeDetailId);
    if (!canManageTask(t)) return;

    t.checklist.splice(index, 1);
    persist();
    openDetail(t.id);
}

function addComment() {
    const t = findTask(activeDetailId);
    const input = document.getElementById("commentText");
    const text = input.value.trim();

    if (!t || !text) return;

    if (!t.comments) t.comments = [];

    t.comments.push({
        user: currentUser,
        text,
        time: new Date().toLocaleString("vi-VN")
    });

    addActivity(t, "Thêm bình luận");
    persist();
    openDetail(t.id);
}

// ==========================================
// THÔNG BÁO
// ==========================================

function addNotification(target, title, message, taskId, key = null, type = "info") {
    notifications.push({
        id: uid(),
        target,
        title,
        message,
        taskId,
        key,
        type,
        read: false,
        createdAt: new Date().toLocaleString("vi-VN")
    });
}

function checkNotifications() {
    const today = dateToday();
    let changed = false;

    myTasks().forEach(t => {
        if (!t.due || t.status === "done") return;

        const days = Math.round(
            (new Date(t.due + "T00:00:00") -
             new Date(today + "T00:00:00")) / 86400000
        );

        const type = days < 0 ? "overdue" : days <= 2 ? "soon" : null;
        if (!type) return;

        const key = `deadline-${t.id}-${type}-${t.due}`;
        const exists = notifications.some(n =>
            n.target === currentUser && n.key === key
        );

        if (!exists) {
            addNotification(
                currentUser,
                type === "overdue" ? "Công việc quá hạn" : "Sắp đến hạn",
                `${t.title} — ${days < 0 ? "Quá hạn " + Math.abs(days) + " ngày" : "Còn " + days + " ngày"}`,
                t.id,
                key,
                type
            );
            changed = true;
        }
    });

    if (changed) persist();
}

function updateNoticeCount() {
    const unread = notifications.filter(
        n => n.target === currentUser && !n.read
    ).length;

    const badge = document.getElementById("noticeCount");
    if (badge) {
        badge.textContent = unread;
        badge.hidden = unread === 0;
    }
}

function renderNotifications() {
    const container = document.getElementById("notificationList");
    if (!container) return;

    const list = notifications
        .filter(n => n.target === currentUser)
        .slice()
        .reverse();

    container.innerHTML = list.map(n => `
        <div class="notification ${n.read ? "" : "unread"} ${esc(n.type || "")}"
             onclick="readNotification(${n.id})">
            <div>
                <b>${esc(n.title)}</b>
                <p>${esc(n.message)}</p>
                <small class="muted">${esc(n.createdAt)}</small>
            </div>
            ${n.read ? "" : '<span class="status-badge">Mới</span>'}
        </div>
    `).join("") || '<p class="muted" style="padding:22px;text-align:center">Không có thông báo nào.</p>';
}

function readNotification(id) {
    const notice = notifications.find(n => n.id === Number(id));
    if (!notice) return;

    notice.read = true;
    persist();
    updateNoticeCount();
    renderNotifications();

    if (notice.taskId) openDetail(notice.taskId);
}

function markNotificationsRead() {
    notifications.forEach(n => {
        if (n.target === currentUser) n.read = true;
    });
    persist();
    updateNoticeCount();
    renderNotifications();
}

// ==========================================
// CÀI ĐẶT & SAO LƯU DỮ LIỆU
// ==========================================

function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function exportJSON() {
    const payload = {
        exportedAt: new Date().toISOString(),
        user: currentUser,
        projects: myProjects(),
        tasks: myTasks()
    };
    downloadFile(
        `taskflow-backup-${dateToday()}.json`,
        JSON.stringify(payload, null, 2),
        "application/json"
    );
}

function exportCSV() {
    const headers = ["Tiêu đề", "Mô tả", "Dự án", "Người phụ trách", "Trạng thái", "Ưu tiên", "Ngày bắt đầu", "Hạn hoàn thành"];
    const escapeCSV = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = myTasks().map(t => [
        t.title,
        t.desc,
        projectTitle(t.projectId),
        t.assignee,
        statusText(t.status),
        t.priority,
        t.start || "",
        t.due || ""
    ].map(escapeCSV).join(","));

    const csvContent = "\uFEFF" + [headers.map(escapeCSV).join(","), ...rows].join("\n");
    downloadFile(`taskflow-tasks-${dateToday()}.csv`, csvContent, "text/csv;charset=utf-8;");
}

function importJSON(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (!Array.isArray(parsed.tasks)) {
                alert("File JSON không đúng định dạng sao lưu của TaskFlow Pro.");
                return;
            }

            const existingProjectIds = new Set(projects.map(p => p.id));
            if (Array.isArray(parsed.projects)) {
                parsed.projects.forEach(p => {
                    if (p && p.name && !existingProjectIds.has(Number(p.id))) {
                        projects.push({
                            ...p,
                            id: Number(p.id) || uid(),
                            owner: currentUser,
                            members: Array.from(new Set([currentUser, ...(p.members || [])]))
                        });
                    }
                });
            }

            const existingTaskIds = new Set(tasks.map(t => t.id));
            let importedCount = 0;

            parsed.tasks.forEach((t, idx) => {
                if (!t || !t.title) return;
                const newId = existingTaskIds.has(Number(t.id)) ? uid() + idx : (Number(t.id) || uid() + idx);
                tasks.push({
                    ...t,
                    id: newId,
                    owner: currentUser,
                    assignee: t.assignee || currentUser,
                    projectId: t.projectId ? Number(t.projectId) : null
                });
                importedCount++;
            });

            persist();
            refreshViews();
            alert(`Đã nhập thành công ${importedCount} công việc!`);
        } catch {
            alert("Không thể đọc file JSON. Vui lòng kiểm tra lại.");
        } finally {
            event.target.value = "";
        }
    };
    reader.readAsText(file);
}

function clearMyTasks() {
    const count = tasks.filter(t => t.owner === currentUser).length;
    if (!count) {
        alert("Bạn không có công việc nào để xóa.");
        return;
    }

    if (!confirm(`Xóa vĩnh viễn toàn bộ ${count} công việc do bạn tạo?`)) return;

    tasks = tasks.filter(t => t.owner !== currentUser);
    persist();
    refreshViews();
}

// ==========================================
// KHỞI ĐỘNG ỨNG DỤNG
// ==========================================

// ==========================================
// DỌN DỮ LIỆU MẪU CŨ (chạy khi mở trang)
// Bản trước tự tạo 4 công việc mẫu cho mỗi tài khoản. Chỉ xóa đúng các việc
// đó khi còn nguyên (chưa sửa, chưa thêm checklist/bình luận). Việc do người
// dùng tự tạo không bao giờ bị đụng tới.
// ==========================================

function removeLegacySampleTasks() {
    const sampleTitles = [
        "Hoàn thành bài tập lập trình",
        "Thiết kế giao diện website",
        "Chuẩn bị bài thuyết trình",
        "Kiểm tra tiến độ dự án"
    ];

    const isUntouchedSample = t =>
        sampleTitles.includes(t.title) &&
        Array.isArray(t.labels) && t.labels.length === 1 && t.labels[0] === "Mẫu" &&
        t.owner === t.assignee &&
        !t.projectId &&
        !(t.comments || []).length &&
        !(t.checklist || []).length &&
        (t.activity || []).length === 1 &&
        t.activity[0].text === "Tạo công việc mẫu";

    const removed = tasks.filter(isUntouchedSample);
    if (!removed.length) return;

    const ids = new Set(removed.map(t => t.id));
    tasks = tasks.filter(t => !ids.has(t.id));
    notifications = notifications.filter(n => !ids.has(n.taskId));
    persist();
}

removeLegacySampleTasks();

if (currentUser && users.some(u => u.name === currentUser)) {
    startApp();
}

// ---- Cần làm hôm nay ----
function renderToday() {
    const el = document.getElementById("todayList");
    if (!el) return;
    const now = dateToday();
    const open = myTasks().filter(t => t.status !== "done" && t.due).sort((a, b) => a.due.localeCompare(b.due));
    let rows = open.filter(t => t.due <= now);
    let note = "";
    if (!rows.length) {
        rows = open.slice(0, 3);
        note = `<p class="muted">Không có việc quá hạn hoặc đến hạn hôm nay.${rows.length ? " Sắp tới:" : ""}</p>`;
    }
    const days = d => Math.round((new Date(now) - new Date(d)) / 864e5);
    el.innerHTML = note + rows.map(t => {
        const n = days(t.due);
        const tag = n > 0 ? `<span class="due late">Quá hạn ${n} ngày</span>` : n === 0 ? `<span class="due now">Hôm nay</span>` : `<span class="due">${formatDate(t.due)}</span>`;
        return `<button class="today-row" onclick="openDetail(${t.id})"><b>${esc(t.title)}</b><small>${esc(projectTitle(t.projectId))}</small>${tag}</button>`;
    }).join("");
}
const _renderDashboard = renderDashboard;
renderDashboard = function () { _renderDashboard(); renderToday(); };

document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.querySelectorAll(".modal.show").forEach(m => m.classList.remove("show"));
});


// ---- Giao diện sáng / tối ----
function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function applyTheme(theme, save) {
    document.documentElement.dataset.theme = theme;
    if (save) { try { localStorage.setItem("tf_theme", theme); } catch (e) {} }
    document.querySelectorAll(".theme-toggle").forEach(b => b.setAttribute("aria-pressed", theme === "dark"));
    const dash = document.getElementById("dashboard");
    if (dash && !dash.hidden && !document.getElementById("app").hidden) renderDashboard();
}

function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
}

applyTheme(document.documentElement.dataset.theme || "light", false);

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => {
    let saved = null;
    try { saved = localStorage.getItem("tf_theme"); } catch (err) {}
    if (!saved) applyTheme(e.matches ? "dark" : "light", false);
});


// ---- Lịch: chọn ngày và xem việc của ngày (hiện trên điện thoại) ----
function selectDay(date) {
    calSelected = date;
    renderCalendar();
}

function renderDayDetail(date) {
    const el = document.getElementById("dayDetail");
    if (!el) return;
    const names = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
    const label = `${names[new Date(date + "T00:00:00").getDay()]}, ${formatDate(date)}`;
    const list = myTasks().filter(t => t.due === date);
    el.innerHTML = `<h3>${label}</h3>` + (list.length
        ? list.map(t => `<button class="today-row" onclick="openDetail(${t.id})"><b>${esc(t.title)}</b><small>${esc(projectTitle(t.projectId))}</small><span class="due">${statusText(t.status)}</span></button>`).join("")
        : `<p class="muted day-empty">Không có công việc ngày này.</p>`)
        + `<button class="btn full" onclick="openTask(); const f = document.getElementById('fDue'); if (f) f.value = '${date}'">Tạo công việc ngày này</button>`;
}


// ==========================================
// HƯỚNG DẪN LẦN ĐẦU
// ==========================================

const fieldOf = id => () => document.getElementById(id).closest(".field");

const TOUR_STEPS = [
    { target: () => document.querySelector(".top-actions .btn.primary"), click: true, next: "Mở form",
      title: "Bắt đầu từ đây", text: "Bấm nút “Tạo công việc” để thêm việc đầu tiên của bạn. Hướng dẫn sẽ chỉ từng ô trong form." },
    { target: fieldOf("fTitle"), title: "Tên công việc",
      text: "Ghi ngắn gọn việc cần làm, ví dụ “Nộp báo cáo cuối kỳ”. Đây là ô duy nhất bắt buộc." },
    { target: fieldOf("fDesc"), title: "Mô tả chi tiết",
      text: "Thêm ghi chú, yêu cầu hoặc tài liệu liên quan. Có thể để trống." },
    { target: fieldOf("fProject"), title: "Dự án",
      text: "Chọn “Công việc cá nhân” hoặc một dự án nhóm. Dự án được tạo ở mục Dự án." },
    { target: fieldOf("fAssignee"), title: "Người phụ trách",
      text: "Ai sẽ làm việc này. Mặc định là bạn, và có thể giao cho tài khoản khác trên trình duyệt này." },
    { target: fieldOf("fStatus"), title: "Trạng thái",
      text: "Việc đang ở bước nào: Chưa làm, Đang làm hay Hoàn thành. Sau này bạn cũng đổi được bằng cách kéo thẻ trên Kanban." },
    { target: fieldOf("fPriority"), title: "Mức độ ưu tiên",
      text: "Cao, Trung bình hoặc Thấp. Mức này hiện thành nhãn màu trên thẻ để bạn nhận ra việc gấp." },
    { target: fieldOf("fStart"), title: "Ngày bắt đầu", text: "Ngày bạn dự định bắt đầu làm. Có thể để trống." },
    { target: fieldOf("fDue"), title: "Hạn hoàn thành",
      text: "Việc quá hạn hoặc đến hạn hôm nay sẽ hiện ở đầu trang Tổng quan, và hạn cũng quyết định ngày việc xuất hiện trên Lịch." },
    { target: fieldOf("fLabels"), title: "Nhãn phân loại",
      text: "Gõ vài từ khóa cách nhau bằng dấu phẩy, ví dụ “Thiết kế, Kiểm thử”, để dễ nhận ra nhóm việc." },
    { target: () => document.querySelector("#taskModal .modal-footer .btn.primary"), title: "Lưu lại", next: "Xong",
      text: "Bấm nút này để thêm việc. Sau đó bạn sẽ thấy nó ở Tổng quan, Kanban, Danh sách và Lịch." }
];

let tour = null;

function tourKey() { return "tf_tour_" + currentUser; }

function maybeStartTour() {
    let seen = true;
    try { seen = !!localStorage.getItem(tourKey()); } catch (e) {}
    if (seen) return;
    setTimeout(() => { if (!tour && !document.getElementById("app").hidden) startTour(); }, 700);
}

function startTour() {
    if (tour) return;
    closeTask();
    showPage("dashboard");
    window.scrollTo(0, 0);

    const layer = document.createElement("div");
    layer.className = "tour-layer";
    layer.innerHTML = `
        <div class="tour-block"></div>
        <div class="tour-hole"></div>
        <div class="tour-tip" role="dialog" aria-label="Hướng dẫn" aria-live="polite">
            <i class="tour-arrow"></i>
            <p class="tour-step"></p>
            <h4 class="tour-title"></h4>
            <p class="tour-text"></p>
            <div class="tour-actions">
                <button type="button" class="tour-skip">Bỏ qua</button>
                <span>
                    <button type="button" class="btn tour-back">Quay lại</button>
                    <button type="button" class="btn primary tour-next">Tiếp</button>
                </span>
            </div>
        </div>`;
    document.body.appendChild(layer);

    tour = { i: 0, layer, hole: layer.querySelector(".tour-hole"), tip: layer.querySelector(".tour-tip") };
    tour.layer.querySelector(".tour-skip").onclick = () => endTour(true);
    tour.layer.querySelector(".tour-back").onclick = () => showTourStep(tour.i - 1);
    tour.layer.querySelector(".tour-next").onclick = tourNext;
    tour.hole.onclick = () => { if (TOUR_STEPS[tour.i].click) tourNext(); };

    tour.onResize = () => positionTour();
    tour.onKey = e => { if (e.key === "Escape") { e.stopPropagation(); endTour(true); } };
    window.addEventListener("resize", tour.onResize);
    document.addEventListener("keydown", tour.onKey, true);

    showTourStep(0);
}

function tourNext() {
    const step = TOUR_STEPS[tour.i];
    if (step.click) {
        step.target().click();
        setTimeout(() => { if (tour) showTourStep(1); }, 250);
    } else if (tour.i === TOUR_STEPS.length - 1) {
        endTour(false);
    } else {
        showTourStep(tour.i + 1);
    }
}

function showTourStep(i) {
    if (i === 0 && document.getElementById("taskModal").classList.contains("show")) closeTask();
    tour.i = i;
    const step = TOUR_STEPS[i];
    const L = tour.layer;

    L.querySelector(".tour-step").textContent = `Bước ${i + 1} / ${TOUR_STEPS.length}`;
    L.querySelector(".tour-title").textContent = step.title;
    L.querySelector(".tour-text").textContent = step.text;
    L.querySelector(".tour-next").textContent = step.next || "Tiếp";
    L.querySelector(".tour-back").style.visibility = i === 0 ? "hidden" : "visible";
    tour.hole.classList.toggle("click", !!step.click);

    const target = step.target();
    if (target && target.scrollIntoView) target.scrollIntoView({ block: "center", inline: "nearest" });
    requestAnimationFrame(() => { positionTour(); L.querySelector(".tour-next").focus({ preventScroll: true }); });
}

function positionTour() {
    if (!tour) return;
    const target = TOUR_STEPS[tour.i].target();
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = 6, vw = window.innerWidth, vh = window.innerHeight;

    Object.assign(tour.hole.style, {
        left: r.left - pad + "px", top: r.top - pad + "px",
        width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px"
    });

    const width = Math.min(340, vw - 24);
    tour.tip.style.width = width + "px";
    const h = tour.tip.offsetHeight;
    const below = vh - (r.bottom + pad) >= h + 24;
    let top = below ? r.bottom + pad + 14 : r.top - pad - 14 - h;
    top = Math.max(8, Math.min(top, vh - h - 8));
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, vw - width - 12));
    tour.tip.style.top = top + "px";
    tour.tip.style.left = left + "px";

    const arrow = tour.tip.querySelector(".tour-arrow");
    arrow.className = "tour-arrow " + (below ? "up" : "down");
    arrow.style.left = Math.max(16, Math.min(r.left + r.width / 2 - left - 8, width - 32)) + "px";
}

function endTour(skipped) {
    if (!tour) return;
    window.removeEventListener("resize", tour.onResize);
    document.removeEventListener("keydown", tour.onKey, true);
    tour.layer.remove();
    tour = null;
    try { localStorage.setItem(tourKey(), "1"); } catch (e) {}
    if (skipped) closeTask();
    else { const t = document.getElementById("fTitle"); if (t) t.focus(); }
}
