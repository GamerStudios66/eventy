// ===============================
// EVENT DATABASE
// ===============================
// ===============================
// SOUND SYSTEM
// ===============================
const sounds = {
    hover: document.getElementById("hover-sound"),
    click: document.getElementById("click-sound"),
    delete: document.getElementById("delete-sound")
};
let sfxEnabled = true;

function playSound(type) {
    if (!sfxEnabled) return;
    if (!sounds[type]) return;
    sounds[type].currentTime = 0;
    sounds[type]
        .play()
        .catch(() => {});
}
document.addEventListener("mouseover", e => {
    if (e.target.closest("button")) {
        playSound("hover");
    }
});
document.addEventListener("click", e => {
    if (e.target.closest("button")) {
        playSound("click");
    }
});

// ===============================
// STORAGE
// ===============================
const storageKeys = {
    currentUser: "eventy-current-user-v1"
};
let eventsDatabase = {};
let currentUser = null;
let isAdmin = false;

function saveCurrentUser() {
    if (currentUser) {
        localStorage.setItem(
            storageKeys.currentUser,
            JSON.stringify(currentUser)
        );
    } else {
        localStorage.removeItem(
            storageKeys.currentUser
        );
    }
}

function loadPersistedData() {
    try {
        currentUser = JSON.parse(localStorage.getItem(storageKeys.currentUser));
        if (currentUser && !currentUser.token) currentUser = null;
    } catch {
        currentUser = null;
    }
}

// ===============================
// BUBBLES
// ===============================
function initBubbles() {
    const container = document.getElementById("bubble-container");
    if (!container) return;
    for (let i = 0; i < 50; i++) {
        const bubble = document.createElement("div");
        bubble.className = "bubble";
        let size = Math.random() * 35 + 15;
        bubble.style.width = size + "px";
        bubble.style.height = size + "px";
        bubble.style.left = Math.random() * 100 + "%";
        bubble.style.animationDuration = Math.random() * 8 + 6 + "s";
        bubble.style.animationDelay = Math.random() * 8 + "s";
        container.appendChild(bubble);
    }
}

// ===============================
// PAGE SYSTEM
// ===============================
function switchPage(page) {
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    const target = document.getElementById(page);
    if (target) {
        target.classList.add("active");
    }
}
document.addEventListener("click", e => {
    const button = e.target.closest("[data-page]");
    if (button) {
        switchPage(button.dataset.page);
    }
});

// ===============================
// LOGIN / SIGNUP
// ===============================
let authMode = "login";
let verificationRequested = false;
const emailApiBaseUrl = window.EVENTY_API_BASE_URL || "http://localhost:3000";

async function callApi(path, payload = null, method = "POST") {
    const headers = {};
    if (payload !== null) headers["Content-Type"] = "application/json";
    if (currentUser?.token) headers.Authorization = `Bearer ${currentUser.token}`;
    const response = await fetch(`${emailApiBaseUrl}${path}`, {
        method,
        headers,
        ...(payload !== null ? { body: JSON.stringify(payload) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
        throw new Error(result.error || "Požiadavka sa nepodarila.");
    }
    return result;
}

async function loadEventsFromServer() {
    const result = await callApi("/api/events", null, "GET");
    eventsDatabase = result.events || {};
    generateCalendar();
}

function setAuthMode(mode) {
    authMode = mode;
    const title = document.getElementById("auth-title");
    const name = document.getElementById("auth-name");
    const password = document.getElementById("login-password");
    const submit = document.getElementById("auth-submit-btn");
    const signup = document.getElementById("signup-link");
    const message = document.getElementById("auth-message");
    const verificationCode = document.getElementById("verification-code");
    const verificationControls = document.getElementById("verification-controls");
    verificationRequested = false;
    verificationCode.classList.add("hidden");
    verificationCode.required = false;
    verificationCode.value = "";
    verificationControls.classList.add("hidden");

    if (mode === "signup") {
        title.innerText = "VYTVORIŤ ÚČET";
        name.classList.remove("hidden");
        name.required = true;
        password.classList.remove("hidden");
        password.required = true;
        submit.innerText = "Vytvoriť účet";
        signup.innerText = "Máte účet?";
        message.innerText = "Vytvorte si nový účet.";
    } else {
        title.innerText = "PRIHLÁSENIE";
        name.classList.add("hidden");
        name.required = false;
        password.classList.remove("hidden");
        password.required = true;
        submit.innerText = "Prihlásiť sa";
        signup.innerText = "Nemáte účet?";
        message.innerText = "Prihláste sa a pokračujte.";
    }
}

document.getElementById("signup-link").onclick = () => {
    if (document.getElementById("auth-submit-btn").disabled) return;
    setAuthMode(authMode === "signup" ? "login" : "signup");
};

document.getElementById("paste-code-btn").onclick = async () => {
    const codeInput = document.getElementById("verification-code");
    const message = document.getElementById("auth-message");
    if (!navigator.clipboard?.readText) {
        message.innerText = "Prehliadač nedovolil prístup k schránke. Vložte kód ručne.";
        codeInput.focus();
        return;
    }
    try {
        const clipboardText = await navigator.clipboard.readText();
        const code = clipboardText.match(/[0-9]{6}/);
        if (!code) {
            message.innerText = "V schránke sa nenašiel 6-miestny kód.";
            return;
        }
        codeInput.value = code[0];
        message.innerText = "Kód bol vložený. Overte svoj účet.";
        codeInput.focus();
    } catch {
        message.innerText = "Prehliadač nedovolil prístup k schránke. Vložte kód ručne.";
        codeInput.focus();
    }
};

document.getElementById("login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const submitButton = document.getElementById("auth-submit-btn");
    const isSignup = authMode === "signup";
    if (isSignup && submitButton.disabled) return;
    const formInputs = document.querySelectorAll("#login-form input");
    if (isSignup) {
        submitButton.disabled = true;
        submitButton.classList.add("is-loading");
        submitButton.setAttribute("aria-busy", "true");
        formInputs.forEach(input => input.disabled = true);
    }

    try {
        const email = document.getElementById("login-email").value.trim().toLowerCase();
        const password = document.getElementById("login-password").value;
        const name = document.getElementById("auth-name").value.trim();
        const message = document.getElementById("auth-message");

        if (isSignup) {
            if (!name) {
                message.innerText = "Zadajte meno.";
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                message.innerText = "Zadajte platnú e-mailovú adresu.";
                return;
            }
            if (password.length < 8) {
                message.innerText = "Heslo musí mať aspoň 8 znakov.";
                return;
            }
            if (!verificationRequested) {
                try {
                    await callApi("/api/email/verification", { email });
                    verificationRequested = true;
                    const verificationCode = document.getElementById("verification-code");
                    verificationCode.classList.remove("hidden");
                    verificationCode.required = true;
                    document.getElementById("verification-controls").classList.remove("hidden");
                    submitButton.innerText = "Overiť a vytvoriť účet";
                    message.innerText = "Poslali sme vám e-mail na overenie emailovej adresy. Kopírujte kód, a overte svoj účet.";
                    verificationCode.focus();
                } catch (error) {
                    message.innerText = error.message;
                }
                return;
            }
            const code = document.getElementById("verification-code").value.trim();
            if (!/^[0-9]{6}$/.test(code)) {
                message.innerText = "Zadajte 6-miestny overovací kód.";
                return;
            }
            try {
                const result = await callApi("/api/register", { email, name, password, code });
                currentUser = result.user;
                updateAccountMenu();
                saveCurrentUser();
                switchPage("events-screen");
                loadEventsFromServer().catch(error => {
                    message.innerText = error.message;
                });
            } catch (error) {
                message.innerText = error.message;
            }
            return;
        }

        try {
            const result = await callApi("/api/login", { email, password });
            currentUser = result.user;
            updateAccountMenu();
            saveCurrentUser();
            switchPage("events-screen");
            loadEventsFromServer().catch(error => {
                message.innerText = error.message;
            });
        } catch (error) {
            message.innerText = error.message;
        }
    } finally {
        if (isSignup) {
            submitButton.disabled = false;
            submitButton.classList.remove("is-loading");
            submitButton.removeAttribute("aria-busy");
            formInputs.forEach(input => input.disabled = false);
        }
    }
});

// ===============================
// CALENDAR ENGINE
// ===============================
const now = new Date();
let displayYear = now.getFullYear();
let displayMonth = now.getMonth();
const monthNamesSlovak = [
    "JANUÁR", "FEBRUÁR", "MAREC", "APRÍL", "MÁJ", "JÚN",
    "JÚL", "AUGUST", "SEPTEMBER", "OKTÓBER", "NOVEMBER", "DECEMBER"
];
const dayLabels = ["PO", "UT", "ST", "ŠT", "PI", "SO", "NE"];
let selectedDate = null;

function updateAccountMenu() {
    const menu = document.getElementById("account-menu");
    isAdmin = Boolean(currentUser && currentUser.isAdmin);

    if (currentUser) {
        menu.classList.remove("hidden");
        document.getElementById("account-name").innerText = currentUser.name;
    } else {
        menu.classList.add("hidden");
    }
}

function updateBadgeCount(id, count) {
    const badge = document.getElementById(id);
    if (!badge) return;
    badge.innerText = count;
    badge.classList.toggle("hidden", count === 0);
}

function countEventsForMonth(year, month) {
    let count = 0;
    Object.keys(eventsDatabase).forEach(date => {
        const d = new Date(date);
        if (d.getFullYear() === year && d.getMonth() === month) {
            count += eventsDatabase[date].length;
        }
    });
    return count;
}

function generateCalendar() {
    const title = document.getElementById("calendar-month-title");
    title.innerText = `${monthNamesSlovak[displayMonth]} ${displayYear}`;
    const grid = document.getElementById("calendar-grid-target");
    grid.innerHTML = "";

    dayLabels.forEach(day => {
        let header = document.createElement("div");
        header.className = "day-header";
        header.innerText = day;
        grid.appendChild(header);
    });

    let first = new Date(displayYear, displayMonth, 1);
    let offset = first.getDay() - 1;
    if (offset < 0) offset = 6;

    for (let i = 0; i < offset; i++) {
        let empty = document.createElement("div");
        empty.className = "day-box calendar-padding";
        grid.appendChild(empty);
    }

    let total = new Date(displayYear, displayMonth + 1, 0).getDate();
    for (let day = 1; day <= total; day++) {
        let box = document.createElement("div");
        box.className = "day-box";
        box.innerText = day;
        let date = `${displayYear}-${String(displayMonth+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;

        if (day === now.getDate() && displayMonth === now.getMonth() && displayYear === now.getFullYear()) {
            box.classList.add("current-day");
        }

        if (eventsDatabase[date] && eventsDatabase[date].length > 0) {
            box.classList.add("has-event");
            eventsDatabase[date].forEach(ev => {
                let tag = document.createElement("span");
                tag.className = "event-tag";
                tag.innerText = ev.tag;
                box.appendChild(tag);
            });
            box.onclick = () => openEventInfo(date);
        } else {
            box.classList.add("empty");
            box.onclick = () => openAddEventModal(date);
        }
        grid.appendChild(box);
    }

    updateBadgeCount(
        "prev-month-badge",
        countEventsForMonth(displayMonth === 0 ? displayYear - 1 : displayYear, displayMonth === 0 ? 11 : displayMonth - 1)
    );
    updateBadgeCount(
        "next-month-badge",
        countEventsForMonth(displayMonth === 11 ? displayYear + 1 : displayYear, displayMonth === 11 ? 0 : displayMonth + 1)
    );
}

// ===============================
// EVENT INFO & DELETION WITH ANIMATION
// ===============================
function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

async function deleteEvent(date, eventId, cardElement) {
    try {
        await callApi(`/api/events/${encodeURIComponent(eventId)}`, null, "DELETE");
    } catch (error) {
        alert(error.message);
        return;
    }

    playSound("delete");
    const performDelete = () => {
        eventsDatabase[date] = (eventsDatabase[date] || []).filter(event => String(event.id) !== String(eventId));
        if (eventsDatabase[date].length === 0) delete eventsDatabase[date];
        if (eventsDatabase[date]) openEventInfo(date);
        else switchPage("events-screen");
        generateCalendar();
    };

    if (cardElement) {
        cardElement.classList.add("deleting");
        setTimeout(performDelete, 400);
    } else {
        performDelete();
    }
}

function openEventInfo(date) {
    selectedDate = date;
    const events = eventsDatabase[date];
    if (!events || events.length === 0) return;

    let html = "";
    events.forEach(ev => {
        const canDelete = Boolean(currentUser && (isAdmin || currentUser.email === ev.ownerEmail));
        html += `
        <div class="event-info-box">
            <div class="event-info-header">
                <h1>${escapeHtml(ev.tag)}</h1>
                ${canDelete ? `
                <button class="delete-event-btn" data-date="${escapeHtml(date)}" data-id="${Number(ev.id)}" title="Vymazať udalosť">
                    <img src="assets/trash_can_icon.png" alt="Delete">
                </button>
                ` : ""}              
            </div>
            <h2>${escapeHtml(ev.title)}</h2>
            <p>${escapeHtml(ev.desc)}</p>
        </div>
        `;
    });

    const listContainer = document.getElementById("dynamic-events-list");
    listContainer.innerHTML = html;

    listContainer.querySelectorAll(".delete-event-btn").forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const card = btn.closest(".event-info-box");
            deleteEvent(btn.dataset.date, Number(btn.dataset.id), card);
        };
    });

    document.getElementById("add-event-from-detail-btn").onclick = () => {
        openAddEventModal(date);
    };

    switchPage("detail-screen");
}

document.getElementById("add-event-from-detail-btn").onclick = () => {
    openAddEventModal(selectedDate);
};

// ===============================
// ADD EVENT MODAL
// ===============================
function openAddEventModal(date = null) {
    document.getElementById("event-modal").classList.remove("hidden");
    if (date) {
        document.getElementById("event-date").value = date;
    }
}

function closeAddEventModal() {
    document.getElementById("event-modal").classList.add("hidden");
    document.getElementById("add-event-form").reset();
}

document.getElementById("cancel-event-btn").onclick = closeAddEventModal;
document.getElementById("event-modal").onclick = e => {
    if (e.target.id === "event-modal") {
        closeAddEventModal();
    }
};

document.getElementById("add-event-form").onsubmit = async e => {
    e.preventDefault();
    const date = document.getElementById("event-date").value;
    const event = {
        tag: document.getElementById("event-tag").value,
        title: document.getElementById("event-title").value,
        desc: document.getElementById("event-desc").value
    };
    const message = document.getElementById("event-form-message");
    const submitButton = document.querySelector("#add-event-form button[type='submit']");
    submitButton.disabled = true;
    try {
        const result = await callApi("/api/events", { date, ...event });
        if (!eventsDatabase[date]) eventsDatabase[date] = [];
        eventsDatabase[date].push(result.event);
        callApi("/api/email/reminder", { date, title: event.title })
            .catch(error => console.warn("Could not schedule event reminder:", error.message));
        closeAddEventModal();
        generateCalendar();
    } catch (error) {
        message.innerText = error.message;
    } finally {
        submitButton.disabled = false;
    }
};

// ===============================
// MONTH BUTTONS
// ===============================
document.getElementById("prev-month-btn").onclick = () => {
    displayMonth--;
    if (displayMonth < 0) {
        displayMonth = 11;
        displayYear--;
    }
    generateCalendar();
};

document.getElementById("next-month-btn").onclick = () => {
    displayMonth++;
    if (displayMonth > 11) {
        displayMonth = 0;
        displayYear++;
    }
    generateCalendar();
};

// ===============================
// SETTINGS
// ===============================
document.getElementById("sfx-toggle").onchange = e => {
    sfxEnabled = e.target.checked;
};

document.getElementById("theme-picker").oninput = e => {
    document.documentElement.style.setProperty("--accent", e.target.value);
};

document.getElementById("logout-btn").onclick = () => {
    currentUser = null;
    saveCurrentUser();
    updateAccountMenu();
    location.reload();
};

document.getElementById("delete-account-btn").onclick = async () => {
    if (!currentUser) return;
    if (confirm("Naozaj vymazať účet?")) {
        const password = prompt("Zadajte heslo na potvrdenie odstránenia účtu:");
        if (!password) return;
        try {
            await callApi("/api/account/delete", { email: currentUser.email, password });
        } catch (error) {
            alert(error.message);
            return;
        }
        currentUser = null;
        saveCurrentUser();
        location.reload();
    }
};

document.getElementById("settings-btn").onclick = () => {
    document.getElementById("settings-modal").classList.remove("hidden");
};

document.getElementById("settings-modal").onclick = e => {
    if (e.target.id === "settings-modal") {
        document.getElementById("settings-modal").classList.add("hidden");
    }
};

// ===============================
// START
// ===============================
loadPersistedData();
setAuthMode("login");
initBubbles();
generateCalendar();
updateAccountMenu();

if (currentUser) {
    switchPage("events-screen");
    loadEventsFromServer().catch(error => {
        document.getElementById("auth-message").innerText = error.message;
    });
}
