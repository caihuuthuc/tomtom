// import { invoke } from "@tauri-apps/api/core";
// import { listen } from '@tauri-apps/api/event';
const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;

let events = []
let slidesData = [];
let currentSlide = 0;
let slideTimer = null;

const SLIDE_INTERVAL = 5_000;

async function initRealtimeSync() {
    await listen('events_changed', (event) => {
        console.log("Events changed");

        getUpcomingEvents();
    });
    await listen(
        "photos_changed",
        () => {
            console.log("Photos changed");
            loadSlideshow();
        }
    );
}

// ================================
// 1. CẬP NHẬT LỊCH TỪ RUST
// ================================
async function updateCalendar() {
    try {
        const [solar, lunar] = await Promise.all([
            invoke("get_current_solar"),
            invoke("get_current_lunar")
        ]);

        // Dương lịch
        document.getElementById("solarDay").textContent = solar.day;
        document.getElementById("solarMonth").textContent =
            `Tháng ${solar.month}`;
        document.getElementById("solarWeekday").textContent =
            solar.weekday;
        document.getElementById("solarYear").textContent =
            `Năm ${solar.year}`;

        // Âm lịch
        document.getElementById("lunarDay").textContent =
            `${lunar.day} Tháng ${lunar.month}${lunar.leap ? " Nhuận" : ""}`;

        document.getElementById("yearCanChi").textContent =
            `Năm ${lunar.year_can_chi}`;

        console.log("Calendar updated:", solar, lunar);

    } catch (error) {
        console.error("Calendar error:", error);
    }
}

async function getUpcomingEvents() {
    try {
        events = await invoke('get_upcoming_events_handler');
        
        const container = document.getElementById("sidebarEventList");

        if (events.length === 0) {
            container.innerHTML =
                '<p class="events-empty">Chưa có sự kiện sắp tới</p>';
            return;
        }

        events = events.sort((a, b) => {
            const dateA = new Date(
                a.solar_date.year,
                a.solar_date.month - 1,
                a.solar_date.day
            );

            const dateB = new Date(
                b.solar_date.year,
                b.solar_date.month - 1,
                b.solar_date.day
            );

            return dateA - dateB;
        });
        refreshUpcomingEvents();
        
        console.log(" danh sách sự kiện lấy từ PostgreSQL:", events);
    } catch (error) {
        console.log("Upcoming error: ", error)
    }
}

function refreshUpcomingEvents() {
    console.log(" refresh upcoming events:", events);
    const container = document.getElementById("sidebarEventList");
    const eventHTML = events.map(event => {
        return `
            <div class="sidebar-event">

                <div class="event-date">
                    <strong>${event.solar_date.day}</strong>
                    <span>Tháng ${event.solar_date.month}</span>
                </div>

                <div class="event-info">

                    <h4>${event.description}</h4>

                    <div class="event-meta">
                        <span class="event-weekday">
                            ${event.solar_date.weekday}
                        </span>

                        <span class="event-days-left">
                            Còn ${event.days_left} ngày nữa
                        </span>
                    </div>

                    <div class="event-lunar">
                        <span>Âm lịch:</span>
                        <strong>
                            ${event.lunar_date.day}/${event.lunar_date.month}${event.lunar_date.leap ? " (Nhuận)" : ""}
                        </strong>
                    </div>

                </div>

            </div>
        `;
    }).join("");

    // Nếu tối đa 2 sự kiện thì không cần cuộn
    if (events.length <= 3) {
        container.innerHTML = eventHTML;
        return;
    }

    // Nhân đôi danh sách để tạo vòng lặp vô hạn
    container.innerHTML = `
        <div class="events-track">
            <div class="events-group">
                ${eventHTML}
            </div>

            <div class="events-group" aria-hidden="true">
                ${eventHTML}
            </div>
        </div>
    `;

    // Tăng thời gian cuộn theo số lượng sự kiện
    const duration = events.length * 5;

    container.style.setProperty(
        "--scroll-duration",
        `${duration}s`
    );
}


// ================================
// 2. ĐỒNG HỒ THỜI GIAN THỰC
// ================================
function updateClock() {
    const now = new Date();

    const time = now.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
    });

    const clock = document.getElementById("currentTime");

    if (clock) {
        clock.textContent = time;
    }
}


// ================================
// 3. KIỂM TRA NGÀY MỚI
// ================================
function getDateKey() {
    const now = new Date();

    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
    ].join("-");
}


// Slide show

async function loadSlideshow() {
    try {
        const photos = await window.__TAURI__.core.invoke(
            "get_slideshow_images"
        );

        slidesData = photos;

        renderSlideshow(slidesData);

    } catch (error) {
        console.error("Cannot load slideshow:", error);
    }
}

// ======================================
// RENDER SLIDES
// ======================================

function renderSlideshow(images) {
    const container = document.getElementById("slides");

    clearInterval(slideTimer);

    container.innerHTML = "";
    currentSlide = 0;

    if (!images || images.length === 0) {
        return;
    }

    const fragment = document.createDocumentFragment();

    images.forEach((photo, index) => {
        const slide = document.createElement("div");

        slide.className = "slide";

        if (index === 0) {
            slide.classList.add("active");
        }

        const img = document.createElement("img");

        img.src = window.__TAURI__.core.convertFileSrc(
            photo.filepath
        );

        img.alt = `Photo ${photo.id}`;

        slide.appendChild(img);
        fragment.appendChild(slide);
    });

    container.appendChild(fragment);

    if (images.length > 1) {
        startSlideshow();
    }
}

// ======================================
// NEXT SLIDE
// ======================================

function showNextSlide() {
    const slides = document.querySelectorAll(
        "#slides .slide"
    );

    if (slides.length <= 1) return;

    slides[currentSlide].classList.remove("active");

    currentSlide = (currentSlide + 1) % slides.length;

    slides[currentSlide].classList.add("active");
}

// ======================================
// START TIMER
// ======================================

function startSlideshow() {
    clearInterval(slideTimer);

    if (slidesData.length <= 1) return;

    slideTimer = setInterval(
        showNextSlide,
        SLIDE_INTERVAL
    );
}

// ================================
// 4. KHỞI CHẠY SMART CALENDAR
// ================================
document.addEventListener("DOMContentLoaded", () => {
    initRealtimeSync();
    let currentDateKey = getDateKey();

    // Lấy lịch lần đầu tiên
    updateCalendar();

    // Lấy sự kiện sắp tới
    getUpcomingEvents();

    // Khởi chạy đồng hồ
    updateClock();

    // Chạy SlideShow
    loadSlideshow();

    // Đồng hồ cập nhật mỗi giây
    setInterval(updateClock, 1000);

    // Chỉ gọi Rust khi ngày thay đổi
    setInterval(() => {

        const newDateKey = getDateKey();

        if (newDateKey !== currentDateKey) {
            currentDateKey = newDateKey;

            console.log("New day detected:", newDateKey);

            updateCalendar();
            getUpcomingEvents();
        }

    }, 1000);

});