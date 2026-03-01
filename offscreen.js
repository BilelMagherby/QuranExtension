let currentAudio = null;

chrome.runtime.onMessage.addListener(async (message) => {
    if (message.target !== 'offscreen') return;

    if (message.type === 'play-audio') {
        try {
            // Stop current audio if playing
            if (currentAudio) {
                currentAudio.pause();
                currentAudio = null;
            }

            const audioUrl = chrome.runtime.getURL(message.data);
            currentAudio = new Audio(audioUrl);

            await currentAudio.play();
            console.log('Adhan playback started');

            // Close offscreen document after audio finishes (optional but good practice)
            currentAudio.onended = () => {
                currentAudio = null;
                chrome.runtime.sendMessage({ type: 'ADHAN_ENDED' });
            };

        } catch (error) {
            console.error('Error playing audio offscreen:', error);
        }
    } else if (message.type === 'stop-audio') {
        if (currentAudio) {
            currentAudio.pause();
            currentAudio = null;
        }
    }
});

