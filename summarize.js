/**
 * Node.js Script to Summarize rrweb Session Recordings
 * Now 100% compatible with rrweb/console@2
 */
const fs = require('fs');
const path = require('path');

const SESSIONS_DIR = path.join(__dirname, 'sessions');
const OUTPUT_PATH = path.join(__dirname, 'summary.json');

async function generateSummary() {
    console.log('Starting session analysis...');

    if (!fs.existsSync(SESSIONS_DIR)) {
        console.error(`Error: Sessions directory not found at ${SESSIONS_DIR}`);
        return;
    }

    const allSessionsSummary = [];
    const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith('.json'));

    if (sessionFiles.length === 0) {
        console.log('No session files found to analyze.');
        fs.writeFileSync(OUTPUT_PATH, JSON.stringify([], null, 2));
        return;
    }

    for (const fileName of sessionFiles) {
        try {
            const filePath = path.join(SESSIONS_DIR, fileName);
            const sessionData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            if (!sessionData.events || sessionData.events.length === 0) continue;

            console.log(`Analyzing ${fileName}...`);
            const summary = analyzeSession(sessionData);
            allSessionsSummary.push(summary);
        } catch (error) {
            console.error(`Failed to process ${fileName}:`, error);
        }
    }

    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(allSessionsSummary, null, 2));
    console.log(`\nAnalysis complete! Summary saved to ${OUTPUT_PATH}`);
}

function analyzeSession(sessionData) {
    const { sessionID, userID, events } = sessionData;
    const startTime = events[0].timestamp;
    const endTime = events[events.length - 1].timestamp;
    const elementMap = buildElementMap(events);

    return {
        sessionID,
        userID,
        startTime: new Date(startTime).toISOString(),
        durationSeconds: Math.round((endTime - startTime) / 1000),
        userJourney: extractUserJourney(events, startTime),
        clicks: extractClicks(events, elementMap, startTime)
    };
}

function buildElementMap(events) {
    const elementMap = new Map();
    const fullSnapshot = events.find(e => e.type === 2 && e.data?.node?.type === 0);
    if (!fullSnapshot) return elementMap;

    function traverse(node) {
        if (!node || !node.id) return;
        if (node.type === 2) {
            const attributes = node.attributes || {};
            const elementInfo = {
                tagName: node.tagName,
                id: attributes.id || null,
                classes: attributes.class ? attributes.class.split(' ') : [],
                text: ''
            };
            if (node.childNodes) {
                for (const child of node.childNodes) {
                    if (child.type === 3 && child.textContent) {
                        elementInfo.text += child.textContent.trim() + ' ';
                    }
                }
            }
            elementInfo.text = elementInfo.text.trim();
            elementMap.set(node.id, elementInfo);
        }
        if (node.childNodes && (node.type === 0 || node.type === 2)) {
            for (const child of node.childNodes) {
                traverse(child);
            }
        }
    }

    traverse(fullSnapshot.data.node);
    return elementMap;
}

function extractUserJourney(events, startTime) {
    const journey = [];
    let lastUrl = '';
    const navigationEvents = events.filter(e => (e.type === 2 || e.type === 4) && e.data?.href);
    for (const event of navigationEvents) {
        if (event.data.href && event.data.href !== lastUrl) {
            lastUrl = event.data.href;
            journey.push({
                url: lastUrl,
                timestamp: new Date(event.timestamp).toISOString(),
                timeOffsetSeconds: Math.round((event.timestamp - startTime) / 1000)
            });
        }
    }
    return journey;
}

function extractClicks(events, elementMap, startTime) {
    const clickEvents = events.filter(e => e.type === 3 && e.data?.source === 2 && e.data?.type === 2);
    return clickEvents.map(event => {
        const element = elementMap.get(event.data.id) || { tagName: 'Unknown', text: `Node ID ${event.data.id}` };
        return {
            x: event.data.x,
            y: event.data.y,
            element: {
                tagName: element.tagName,
                text: element.text,
                id: element.id,
                classes: element.classes
            },
            timestamp: new Date(event.timestamp).toISOString(),
            timeOffsetSeconds: Math.round((event.timestamp - startTime) / 1000)
        };
    });
}

generateSummary();
