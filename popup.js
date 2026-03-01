const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

document.addEventListener('DOMContentLoaded', async () => {
    initSettings();
    updateDates();
    await updateUI();
    startCountdown();

    // Attempt to refresh location when popup opens
    requestLocation();

    document.getElementById('refresh-btn').addEventListener('click', () => {
        document.getElementById('location-text').textContent = "📍 Refreshing...";
        requestLocation();
    });
});

async function initSettings() {
    const data = await chrome.storage.local.get(['notificationsEnabled', 'adhanEnabled']);

    const notifyToggle = document.getElementById('notify-toggle');
    const adhanToggle = document.getElementById('adhan-toggle');
    const testBtn = document.getElementById('test-adhan');
    let isPlayingTest = false;

    notifyToggle.checked = data.notificationsEnabled !== false;
    adhanToggle.checked = data.adhanEnabled !== false;

    notifyToggle.addEventListener('change', () => {
        chrome.storage.local.set({ notificationsEnabled: notifyToggle.checked });
    });

    adhanToggle.addEventListener('change', () => {
        chrome.storage.local.set({ adhanEnabled: adhanToggle.checked });
    });

    testBtn.addEventListener('click', () => {
        if (!isPlayingTest) {
            chrome.runtime.sendMessage({ type: 'PLAY_TEST_ADHAN' });
            testBtn.textContent = 'Stop';
            testBtn.classList.add('playing');
            isPlayingTest = true;
        } else {
            chrome.runtime.sendMessage({ type: 'STOP_TEST_ADHAN' });
            testBtn.textContent = 'Test';
            testBtn.classList.remove('playing');
            isPlayingTest = false;
        }
    });

    // Listen for audio ended to reset button
    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'ADHAN_ENDED') {
            testBtn.textContent = 'Test';
            testBtn.classList.remove('playing');
            isPlayingTest = false;
        }
    });
}


function updateDates() {
    const now = new Date();
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    document.getElementById('gregorian-date').textContent = now.toLocaleDateString('en-US', options);

    // Basic Hijri fetch (could use a library, but Aladhan API returns it)
}

async function updateUI() {
    const data = await chrome.storage.local.get(['prayerTimes', 'city', 'country']);
    if (!data.prayerTimes) return;

    const list = document.getElementById('prayer-list');
    list.innerHTML = '';

    const now = new Date();
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let nextFound = false;

    PRAYERS.forEach(prayer => {
        const time = data.prayerTimes[prayer];
        const item = document.createElement('li');
        item.className = 'prayer-item';

        const isPast = time < currentTimeStr;
        if (!isPast && !nextFound) {
            item.classList.add('active');
            document.getElementById('next-prayer-name').textContent = prayer;
            nextFound = true;
        }

        item.innerHTML = `
            <span class="prayer-name">${prayer}</span>
            <span class="prayer-time">${time}</span>
        `;
        list.appendChild(item);
    });

    if (!nextFound) {
        // All prayers passed, next is Fajr tomorrow
        document.getElementById('next-prayer-name').textContent = 'Fajr';
        list.children[0].classList.add('active');
    }

    if (data.city) {
        document.getElementById('location-text').textContent = `📍 ${data.city}, ${data.country || ''}`;
    }
}

function startCountdown() {
    setInterval(async () => {
        const data = await chrome.storage.local.get(['prayerTimes']);
        if (!data.prayerTimes) return;

        const now = new Date();
        const nextPrayer = getNextPrayer(data.prayerTimes);

        const diff = nextPrayer.time.getTime() - now.getTime();

        if (diff <= 0) {
            updateUI(); // Refresh UI if prayer time reached
            return;
        }

        const h = Math.floor(diff / 3600000);
        const m = Math.floor((diff % 3600000) / 60000);
        const s = Math.floor((diff % 60000) / 1000);

        document.getElementById('countdown').textContent =
            `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }, 1000);
}

function getNextPrayer(timings) {
    const now = new Date();
    const today = now.toISOString().split('T')[0];

    let next = null;

    for (const prayer of PRAYERS) {
        const [hours, minutes] = timings[prayer].split(':');
        const pTime = new Date();
        pTime.setHours(parseInt(hours), parseInt(minutes), 0, 0);

        if (pTime > now) {
            next = { name: prayer, time: pTime };
            break;
        }
    }

    if (!next) {
        // Tomorrow Fajr
        const [hours, minutes] = timings['Fajr'].split(':');
        const pTime = new Date();
        pTime.setDate(pTime.getDate() + 1);
        pTime.setHours(parseInt(hours), parseInt(minutes), 0, 0);
        next = { name: 'Fajr', time: pTime };
    }

    return next;
}

function requestLocation() {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                fetchPrayerTimesByCoords(latitude, longitude);
            },
            (error) => {
                console.error('Geolocation error:', error);
                // Fallback to City-based fetching (Tunis by default)
                fetchPrayerTimesByCity('Tunis', 'Tunisia');
            },
            { timeout: 10000 }
        );
    } else {
        fetchPrayerTimesByCity('Tunis', 'Tunisia');
    }
}

async function fetchPrayerTimesByCoords(lat, lon) {
    const api = `https://api.aladhan.com/v1/timings?latitude=${lat}&longitude=${lon}&method=11`;
    try {
        const response = await fetch(api);
        const data = await response.json();
        if (data.status === 'OK') {
            const timings = data.data.timings;
            const meta = data.data.meta;

            await chrome.storage.local.set({
                prayerTimes: timings,
                city: data.data.location?.city || 'Your Location',
                country: data.data.location?.country || '',
                hijri: data.data.date.hijri.date
            });

            document.getElementById('hijri-date').textContent = `${data.data.date.hijri.day} ${data.data.date.hijri.month.en} ${data.data.date.hijri.year}`;
            updateUI();

            // Notify background to reschedule alarms
            chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALARMS' });
        }
    } catch (error) {
        console.error('Fetch error:', error);
        document.getElementById('location-text').textContent = "📍 Connection Error";
    }
}

async function fetchPrayerTimesByCity(city, country) {
    const api = `https://api.aladhan.com/v1/timingsByCity?city=${city}&country=${country}&method=11`;
    try {
        const response = await fetch(api);
        const data = await response.json();
        if (data.status === 'OK') {
            const timings = data.data.timings;

            await chrome.storage.local.set({
                prayerTimes: timings,
                city: city,
                country: country,
                hijri: data.data.date.hijri.date
            });

            document.getElementById('hijri-date').textContent = `${data.data.date.hijri.day} ${data.data.date.hijri.month.en} ${data.data.date.hijri.year}`;
            updateUI();
            chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALARMS' });
        }
    } catch (error) {
        console.error('City fetch error:', error);
        document.getElementById('location-text').textContent = "📍 Connection Error";
    }
}
