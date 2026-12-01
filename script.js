// ===============================
// EVENT DATABASE
// ===============================
const defaultEventsDatabase = {
    "2026-08-12": [{
        tag: "Lukáš narodeniny",
        title: "Oslava Lukášovych 12 narodenín!",
        desc: "Budeme hrať bowling, budeme mať aj skákací hrad!! A tí čo budú chcieť hrať futbal tak môžu, a aj nejaké hry!"
    }],
    "2026-07-17": [{
        tag: "Prespávačka",
        title: "Ideme k Maxovi prespať!",
        desc: "Lukáš a Tomáš idú prespať k Maxovi!"
    }]
};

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
    users: "eventy-users-v1",
    currentUser: "eventy-current-user-v1",
    events: "eventy-events-v1"
};
let eventsDatabase = structuredClone(defaultEventsDatabase);
let users = [];
let currentUser = null;
let isAdmin = false;

function saveEvents() {
    localStorage.setItem(
        storageKeys.events,
        JSON.stringify(eventsDatabase)
    );
}

function saveUsers() {
    localStorage.setItem(
        storageKeys.users,
        JSON.stringify(users)
    );
}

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
        const savedEvents = JSON.parse(localStorage.getItem(storageKeys.events));
        if (savedEvents) {
            eventsDatabase = savedEvents;
            Object.keys(eventsDatabase).forEach(date => {
                if (!Array.isArray(eventsDatabase[date])) {
                    eventsDatabase[date] = [eventsDatabase[date]];
                }
            });
        }
    } catch (e) {
        console.log(e);
    }
    try {
        users = JSON.parse(localStorage.getItem(storageKeys.users)) || [];
    } catch {
        users = [];
    }
    try {
        currentUser = JSON.parse(localStorage.getItem(storageKeys.currentUser));
    } catch {
        currentUser = null;
    }
}

// ===============================
// PASSWORD HASH
// ===============================
async function hashPassword(password) {
    const data = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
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

async function callEmailApi(path, payload) {
    const response = await fetch(`${emailApiBaseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
        throw new Error(result.error || "E-mailová služba momentálne nie je dostupná.");
    }
    return result;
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
    verificationRequested = false;
    verificationCode.classList.add("hidden");
    verificationCode.required = false;
    verificationCode.value = "";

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
    setAuthMode(authMode === "signup" ? "login" : "signup");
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
        const password = document.getElementById("login-password").value.trim();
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
            if (users.some(u => u.email === email)) {
                message.innerText = "Tento účet už existuje.";
                return;
            }
            if (!verificationRequested) {
                try {
                    await callEmailApi("/api/email/verification", { email });
                    verificationRequested = true;
                    const verificationCode = document.getElementById("verification-code");
                    verificationCode.classList.remove("hidden");
                    verificationCode.required = true;
                    submitButton.innerText = "Overiť a vytvoriť účet";
                    message.innerText = "Overovací kód sme poslali na váš e-mail.";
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
                await callEmailApi("/api/email/verify-code", { email, code });
            } catch (error) {
                message.innerText = error.message;
                return;
            }
            users.push({
                email,
                name,
                passwordHash: await hashPassword(password)
            });
            saveUsers();
            currentUser = { email, name };
            updateAccountMenu();
            saveCurrentUser();
            switchPage("events-screen");
            return;
        }

        const user = users.find(u => u.email === email);
        if (!user) {
            message.innerText = "Účet neexistuje.";
            return;
        }
        if (user.passwordHash !== await hashPassword(password)) {
            message.innerText = "Nesprávne heslo.";
            return;
        }

        currentUser = { email, name: user.name };
        updateAccountMenu();
        saveCurrentUser();
        switchPage("events-screen");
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
    isAdmin = currentUser && currentUser.email === "66gamerstudios@gmail.com";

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
function deleteEvent(date, index, cardElement) {
    if (!eventsDatabase[date]) return;

    playSound("delete");

    const performDelete = () => {
        eventsDatabase[date].splice(index, 1);

        if (eventsDatabase[date].length === 0) {
            delete eventsDatabase[date];
        }

        saveEvents();

        if (eventsDatabase[date] && eventsDatabase[date].length > 0) {
            openEventInfo(date);
        } else {
            switchPage("events-screen");
        }
        generateCalendar();
    };

    if (cardElement) {
        // Trigger squash + fade + blur interpolation CSS transition
        cardElement.classList.add("deleting");
        
        // Wait 400ms for animation to finish before destroying element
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
    events.forEach((ev, index) => {
        html += `
        <div class="event-info-box">
            <div class="event-info-header">
                <h1>${ev.tag}</h1>
                ${isAdmin ? `
                <button class="delete-event-btn" data-date="${date}" data-index="${index}" title="Vymazať udalosť">
                    <img src="assets/trash_can_icon.png" alt="Delete">
                </button>
                ` : ""}              
            </div>
            <h2>${ev.title}</h2>
            <p>${ev.desc}</p>
        </div>
        `;
    });

    const listContainer = document.getElementById("dynamic-events-list");
    listContainer.innerHTML = html;

    listContainer.querySelectorAll(".delete-event-btn").forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const card = btn.closest(".event-info-box");
            deleteEvent(btn.dataset.date, Number(btn.dataset.index), card);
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

document.getElementById("add-event-form").onsubmit = e => {
    e.preventDefault();
    let date = document.getElementById("event-date").value;
    let event = {
        tag: document.getElementById("event-tag").value,
        title: document.getElementById("event-title").value,
        desc: document.getElementById("event-desc").value
    };
    if (!eventsDatabase[date]) {
        eventsDatabase[date] = [];
    }
    eventsDatabase[date].push(event);
    saveEvents();
    if (currentUser && currentUser.email) {
        callEmailApi("/api/email/reminder", {
            email: currentUser.email,
            date,
            title: event.title
        }).catch(error => console.warn("Could not schedule event reminder:", error.message));
    }
    closeAddEventModal();
    generateCalendar();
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

document.getElementById("delete-account-btn").onclick = () => {
    if (!currentUser) return;
    if (confirm("Naozaj vymazať účet?")) {
        users = users.filter(u => u.email !== currentUser.email);
        saveUsers();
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
}