/**
 * as.js - Session Summarizer
 * Automatically summarizes rrweb session files
 * Usage:
 * node as.js                          → processes all files in sessions/
 * node as.js session_user_xyz.json   → processes only one file
 */
const fs = require('fs');
const path = require('path');
// Add the 'child_process' module to execute external scripts
const { spawn } = require('child_process');

const SESSIONS_DIR = path.join(__dirname, 'sessions');
const SUMMARIES_DIR = path.join(__dirname, 'summaries');
const PROCESSED_DIR = path.join(__dirname, 'sessions_processed');

// Ensure directories exist
[SUMMARIES_DIR, PROCESSED_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

/**
 * NEW FUNCTION
 * Executes the Python script to append the raw session file to the Neo4j graph.
 * @param {string} sessionFilePath The full path to the raw session file.
 */
function appendSessionToGraph(sessionFilePath) {
  // Update this path to where your 'append-session.py' script is located
  const pythonScriptPath = path.join(__dirname, 'append-session.py');

  console.log(`   → Spawning Python script to append ${path.basename(sessionFilePath)} to SKG...`);
  
  const pythonProcess = spawn('python3', [pythonScriptPath, sessionFilePath]);

  pythonProcess.stdout.on('data', (data) => {
    console.log(`   🐍 [PYTHON] ${data.toString().trim()}`);
  });

  pythonProcess.stderr.on('data', (data) => {
    console.error(`   🐍 [PYTHON ERROR] ${data.toString().trim()}`);
  });

  pythonProcess.on('close', (code) => {
    if (code === 0) {
      console.log(`   → Python script finished successfully for ${path.basename(sessionFilePath)}.`);
    } else {
      console.error(`   → Python script for ${path.basename(sessionFilePath)} exited with code ${code}.`);
    }
  });
}

async function generateSummaries(targetFile = null) {
  console.log('Starting session analysis...');
  if (!fs.existsSync(SESSIONS_DIR)) {
    console.error(`Error: Sessions directory not found at ${SESSIONS_DIR}`);
    return;
  }

  // Get list of files to process
  const allFiles = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith('.json'));
  const filesToProcess = targetFile ? allFiles.filter(f => f === targetFile) : allFiles;

  if (filesToProcess.length === 0) {
    console.log(`No matching session files found.${targetFile ? ` (${targetFile})` : ''}`);
    return;
  }

  let processedCount = 0;

  for (const fileName of filesToProcess) {
    const filePath = path.join(SESSIONS_DIR, fileName);
    const summaryPath = path.join(SUMMARIES_DIR, fileName);

    try {
      const rawData = fs.readFileSync(filePath, 'utf8');
      const sessionData = JSON.parse(rawData);

      if (!sessionData.events || sessionData.events.length === 0) {
        console.log(`No events in ${fileName}, skipping.`);
        copyToProcessed(filePath, fileName); // Still copy to processed
        continue;
      }

      console.log(`📊 Analyzing ${fileName}...`);
      const summary = analyzeSession(sessionData);

      // Save summary (overwrite if exists)
      fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
      console.log(`   → Summary saved to summaries/${fileName}`);

      // Copy raw session to backup folder
      copyToProcessed(filePath, fileName);
      
      // After successfully processing, call the function to append the raw session to the graph.
      appendSessionToGraph(filePath);
      
      processedCount++;

    } catch (error) {
      console.error(`❌ Failed to process ${fileName}:`, error);
    }
  }

  console.log('\n✅ Analysis complete!');
  console.log(`📁 Processed: ${processedCount} session(s)`);
  console.log(`\n📦 Summaries: ${SUMMARIES_DIR}`);
  console.log(`💾 Backup: ${PROCESSED_DIR}`);
}

/**
 * Copies a session file to sessions_processed if not already there
 */
function copyToProcessed(filePath, fileName) {
  const destPath = path.join(PROCESSED_DIR, fileName);
  try {
    if (!fs.existsSync(destPath)) {
      fs.copyFileSync(filePath, destPath);
      console.log(`   → Copied to sessions_processed/${fileName}`);
    }
  } catch (err) {
    console.error(`❌ Failed to copy ${fileName} to sessions_processed:`, err);
  }
}

// --- Session Analysis Logic (remains unchanged) ---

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
        tagName: node.tagName || 'div',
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
    const element = elementMap.get(event.data.id) || {
      tagName: 'Unknown',
      text: `Node ID ${event.data.id}`,
      id: null,
      classes: []
    };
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

// ✅ Run with optional filename from command line
const fileNameArg = process.argv[2];
generateSummaries(fileNameArg);
