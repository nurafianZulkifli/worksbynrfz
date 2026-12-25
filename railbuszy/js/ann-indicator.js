// ****************************
// :: Announcement Indicator Dot ::
// ****************************

const NEW_ITEM_DAYS = 7;
const ANN_STORAGE_KEY = 'buszy_ann_state';
const ANN_HAS_UNREAD_KEY = 'buszy_has_unread';
const ANN_JSON_URL = new URL('../../announcements.json', document.currentScript.src).href;

/**
 * Simple hash function for content
 */
function hashCode(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString();
}

function applyDots(hasUnread) {
    const dots = document.querySelectorAll('.ann-indicator-dot');
    dots.forEach(dot => {
        if (hasUnread) {
            dot.classList.add('show');
        } else {
            dot.classList.remove('show');
        }
    });
}

/**
 * Fetch the shared data in the background and compute unread status directly.
 */
async function computeUnreadFromSource() {
    try {
        const response = await fetch(ANN_JSON_URL + '?live=1', { cache: 'no-cache' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const items = (await response.json()).filter(item => !item.audiences || item.audiences.includes('buszy'));
        const storedState = JSON.parse(localStorage.getItem(ANN_STORAGE_KEY) || '{}');
        const now = new Date();
        let hasUnread = false;
        const isFirstVisit = Object.keys(storedState).length === 0;

        items.forEach(item => {
            const id = item.id;
            const dateStr = item.date;
            const annDate = new Date(dateStr);
            const daysSince = (now - annDate) / (1000 * 60 * 60 * 24);
            
            // The rendered heading contains a space before the title, without badge text.
            const content = id + dateStr + ' ' + item.title + item.body;
            const itemHash = hashCode(content);
            const storedHash = storedState[id]?.hash;

            // On first visit (no stored state), all items are unread regardless of age.
            // On subsequent visits, only items within NEW_ITEM_DAYS that haven't been read OR have changed count.
            if (isFirstVisit || (daysSince <= NEW_ITEM_DAYS && (!storedHash || storedHash !== itemHash))) {
                hasUnread = true;
            }
        });

        localStorage.setItem(ANN_HAS_UNREAD_KEY, hasUnread);
        applyDots(hasUnread);
    } catch (e) {
        console.warn('Failed to refresh announcement indicators', e);
    }
}

function updateAnnounceIndicatorDots() {
    const flagValue = localStorage.getItem(ANN_HAS_UNREAD_KEY);

    // Apply cached value immediately so there's no delay
    // Handle both boolean values and string values ("true"/"false")
    const hasUnread = flagValue === 'true' || flagValue === true;
    applyDots(hasUnread);

    // The announcements page updates its own state when the shared list has rendered.
    if (!document.querySelector('.announcements-list')) computeUnreadFromSource();
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', function() {
    updateAnnounceIndicatorDots();
});

// Also initialize if DOM is already loaded
if (document.readyState !== 'loading') {
    updateAnnounceIndicatorDots();
}

// Watch for changes to localStorage (e.g. when ann.html marks items as read)
window.addEventListener('storage', function(e) {
    if (e.key === ANN_HAS_UNREAD_KEY || e.key === ANN_STORAGE_KEY || e.key === null) {
        updateAnnounceIndicatorDots();
    }
});
