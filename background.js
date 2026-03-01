const ALADHAN_API = 'https://api.aladhan.com/v1/timingsByCity';
const PRAYERS_TO_NOTIFY = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

// Initialize default settings
chrome.runtime.onInstalled.addListener(async (details) => {
    const data = await chrome.storage.local.get(['city']);

    // If it's a first install OR if the city is still Mecca, force Tunisia
    if (!data.city || data.city === 'Mecca') {
        await chrome.storage.local.set({
            notificationsEnabled: true,
            adhanEnabled: true,
            lastUpdate: null,
            prayerTimes: null,
            city: 'Tunis',
            country: 'Tunisia'
        });
    }

    // Initial fetch
    updatePrayerTimes();
});

// Alarm listener to trigger prayers
chrome.alarms.onAlarm.addListener((alarm) => {
    if (PRAYERS_TO_NOTIFY.includes(alarm.name)) {
        triggerPrayerNotification(alarm.name);
    } else if (alarm.name === 'REFRESH_TIMES') {
        updatePrayerTimes();
    }
});

// Message listener for manual refreshes or settings updates
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'RESCHEDULE_ALARMS') {
        chrome.storage.local.get(['prayerTimes'], (data) => {
            if (data.prayerTimes) {
                scheduleAlarms(data.prayerTimes);
            }
        });
    } else if (message.type === 'PLAY_TEST_ADHAN') {
        playAdhan();
    } else if (message.type === 'STOP_TEST_ADHAN') {
        stopAdhan();
    } else if (message.type === 'ADHAN_ENDED') {
        // Forward to popup if it's open (though popup hears it too)
        console.log('Adhan finished');
    }
});


async function triggerPrayerNotification(prayerName) {
    const settings = await chrome.storage.local.get(['notificationsEnabled', 'adhanEnabled']);

    if (settings.notificationsEnabled) {
        chrome.notifications.create(prayerName, {
            type: 'basic',
            iconUrl: '/icons/icon128.png',
            title: '🕌 Prayer Time',
            message: `It's time for ${prayerName} prayer!`,
            priority: 2
        });
    }

    if (settings.adhanEnabled) {
        playAdhan();
    }
}

async function playAdhan() {
    try {
        // Create an offscreen document if it doesn't exist
        if (!(await chrome.offscreen.hasDocument())) {
            await chrome.offscreen.createDocument({
                url: 'offscreen.html',
                reasons: ['AUDIO_PLAYBACK'],
                justification: 'To play Adhan sound at prayer times'
            });
            // Small delay to ensure the document is ready to receive messages
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        // Send a message to the offscreen document to play sound
        chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'play-audio',
            data: 'audio/adhan.mp3'
        });
    } catch (error) {
        console.error('Error in playAdhan:', error);
    }
}

// Stop audio when notification is clicked or closed
chrome.notifications.onClicked.addListener((notificationId) => {
    stopAdhan();
});

chrome.notifications.onClosed.addListener((notificationId) => {
    stopAdhan();
});

async function stopAdhan() {
    if (await chrome.offscreen.hasDocument()) {
        chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'stop-audio'
        });
    }
}


async function updatePrayerTimes() {
    const settings = await chrome.storage.local.get(['city', 'country', 'lat', 'lon']);

    let url = `${ALADHAN_API}?city=${settings.city || 'Tunis'}&country=${settings.country || 'Tunisia'}&method=11`;

    if (settings.lat && settings.lon) {
        url = `https://api.aladhan.com/v1/timings?latitude=${settings.lat}&longitude=${settings.lon}&method=11`;
    }

    try {
        const response = await fetch(url);
        const data = await response.json();

        if (data.status === 'OK') {
            const timings = data.data.timings;
            await chrome.storage.local.set({
                prayerTimes: timings,
                lastUpdate: new Date().toISOString()
            });
            scheduleAlarms(timings);
        }
    } catch (error) {
        console.error('Error fetching prayer times:', error);
    }
}

function scheduleAlarms(timings) {
    chrome.alarms.clearAll();

    // Schedule daily refresh at midnight
    chrome.alarms.create('REFRESH_TIMES', {
        periodInMinutes: 1440 // 24 hours
    });

    const now = new Date();

    for (const prayer of PRAYERS_TO_NOTIFY) {
        const timeStr = timings[prayer];
        const [hours, minutes] = timeStr.split(':');

        const prayerTime = new Date();
        prayerTime.setHours(parseInt(hours), parseInt(minutes), 0, 0);

        // If time has passed today, schedule for tomorrow
        if (prayerTime < now) {
            prayerTime.setDate(prayerTime.getDate() + 1);
        }

        chrome.alarms.create(prayer, {
            when: prayerTime.getTime()
        });

        console.log(`Alarm scheduled for ${prayer} at ${prayerTime.toLocaleString()}`);
    }
}
