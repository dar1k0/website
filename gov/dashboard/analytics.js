export async function loadSessionAnalytics() {
    try {
        const response = await fetch(`../summaries/?t=${new Date().getTime()}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const htmlText = await response.text();

        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlText, 'text/html');
        const links = Array.from(doc.querySelectorAll('a'));
        const sessionFiles = links
            .map(link => link.getAttribute('href'))
            .filter(href => href.endsWith('.json'));

        if (sessionFiles.length === 0) {
            throw new Error("No session JSON files found in the 'summaries' directory.");
        }

        const sessionPromises = sessionFiles.map(file => fetch(`../summaries/${file}?t=${new Date().getTime()}`).then(res => {
            if (!res.ok) throw new Error(`Failed to load ${file}`);
            return res.json();
        }));
    
        const sessions = await Promise.all(sessionPromises);
        processAndVisualizeSessions(sessions);
    } catch (error) {
        console.error("Error loading session data:", error);
        const analyticsContainer = document.querySelector('.lg\\:col-span-1.space-y-6');
        if(analyticsContainer) {
            analyticsContainer.innerHTML = `<div class="card p-6 text-red-400"><h2 class="text-xl font-semibold text-white mb-4">Session Analytics Error</h2><p>Could not load session data.</p><p class="mt-2 text-sm text-slate-500">Details: ${error.message}</p></div>`;
        }
    }
}

function processAndVisualizeSessions(sessions) {
    // 1. Calculate and Display Key Metrics
    const totalSessions = sessions.length;
    const totalDuration = sessions.reduce((acc, s) => acc + s.durationSeconds, 0);
    const avgDuration = totalSessions > 0 ? (totalDuration / totalSessions).toFixed(1) : 0;
    const totalClicks = sessions.reduce((acc, s) => acc + s.clicks.length, 0);

    document.getElementById('total-sessions').textContent = totalSessions;
    document.getElementById('avg-duration').textContent = `${avgDuration}s`;
    document.getElementById('total-clicks').textContent = totalClicks;

    // 2. Render Visualizations
    renderJourneyTree(sessions);
    renderDurationBoxPlot(sessions);
    renderVisitsAndDurationChart(sessions);
}

function renderJourneyTree(sessions) {
    const graphContainer = document.getElementById('journey-flow-graph');
    graphContainer.innerHTML = '';

    const root = { name: "start", children: [] };
    sessions.forEach(session => {
        let currentNode = root;
        session.userJourney.forEach(page => {
            const path = new URL(page.url).pathname;
            let childNode = currentNode.children.find(c => c.name === path);
            if (!childNode) {
                childNode = { name: path, children: [], value: 0 };
                currentNode.children.push(childNode);
            }
            childNode.value++;
            currentNode = childNode;
        });
    });
    
    const width = graphContainer.clientWidth;
    const height = graphContainer.clientHeight;
    const radius = Math.min(width, height) / 2 - 60;

    const tree = d3.tree()
        .size([2 * Math.PI, radius])
        .separation((a, b) => (a.parent == b.parent ? 1 : 2) / a.depth);

    const rootNode = d3.hierarchy(root);
    const treeData = tree(rootNode);

    const svg = d3.select(graphContainer).append("svg")
        .attr("width", width)
        .attr("height", height);
    
    const g = svg.append("g")
        .attr("transform", `translate(${width / 2},${height / 2})`);

    const color = d3.scaleOrdinal(d3.schemeCategory10);

    const link = g.selectAll(".tree-link")
        .data(treeData.links())
        .join("path")
        .attr("class", "tree-link")
        .attr("d", d3.linkRadial()
            .angle(d => d.x)
            .radius(d => d.y));

    const node = g.selectAll(".tree-node")
        .data(treeData.descendants())
        .join("g")
        .attr("class", "tree-node")
        .attr("transform", d => `rotate(${d.x * 180 / Math.PI - 90}) translate(${d.y},0)`);

    node.append("circle").attr("r", 6).attr("fill", d => color(d.depth));
    node.append("text")
        .attr("dy", "0.31em")
        .attr("x", d => d.x < Math.PI === !d.children ? 8 : -8)
        .attr("text-anchor", d => d.x < Math.PI === !d.children ? "start" : "end")
        .attr("transform", d => d.x >= Math.PI ? "rotate(180)" : null)
        .text(d => d.data.name);
}


function renderDurationBoxPlot(sessions) {
    const container = document.getElementById('duration-boxplot');
    container.innerHTML = '';

    const durationsByPage = {};
    sessions.forEach(session => {
        session.userJourney.forEach(page => {
            const path = new URL(page.url).pathname;
            if (!durationsByPage[path]) durationsByPage[path] = [];
            durationsByPage[path].push(session.durationSeconds);
        });
    });

    const margin = {top: 10, right: 30, bottom: 30, left: 60};
    const width = container.clientWidth - margin.left - margin.right;
    const height = container.clientHeight - margin.top - margin.bottom;

    const svg = d3.select(container).append("svg")
        .attr("width", width + margin.left + margin.right)
        .attr("height", height + margin.top + margin.bottom)
      .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    const pageNames = Object.keys(durationsByPage);
    const maxDuration = d3.max(sessions, s => s.durationSeconds);

    const y = d3.scaleBand().range([height, 0]).domain(pageNames).padding(.1);
    const x = d3.scaleLinear().domain([0, maxDuration]).range([0, width]);

    svg.append("g").attr("class", "chart-axis").call(d3.axisLeft(y));
    svg.append("g").attr("class", "chart-axis").attr("transform", `translate(0, ${height})`).call(d3.axisBottom(x));

    const color = d3.scaleOrdinal(d3.schemeCategory10);
    
    pageNames.forEach(pageName => {
        const durations = durationsByPage[pageName].sort(d3.ascending);
        const q1 = d3.quantile(durations, .25);
        const median = d3.quantile(durations, .5);
        const q3 = d3.quantile(durations, .75);
        const interQuantileRange = q3 - q1;
        const min = Math.max(0, q1 - 1.5 * interQuantileRange);
        const max = q3 + 1.5 * interQuantileRange;

        const center = y(pageName) + y.bandwidth() / 2;
        const boxHeight = 20;

        svg.append("line").attr("class", "boxplot-whisker").attr("x1", x(min)).attr("x2", x(max)).attr("y1", center).attr("y2", center);
        svg.append("rect").attr("class", "boxplot-box").attr("x", x(q1)).attr("y", center - boxHeight / 2).attr("height", boxHeight).attr("width", x(q3) - x(q1)).attr("fill", color(pageName));
        svg.append("line").attr("class", "boxplot-median").attr("x1", x(median)).attr("x2", x(median)).attr("y1", center - boxHeight / 2).attr("y2", center + boxHeight / 2);
    });
}

function renderVisitsAndDurationChart(sessions) {
    const container = document.getElementById('visits-duration-chart');
    container.innerHTML = '';

    const pageData = {};
    sessions.forEach(session => {
        session.userJourney.forEach(page => {
            const path = new URL(page.url).pathname;
            if (!pageData[path]) {
                pageData[path] = { visits: 0, totalDuration: 0 };
            }
            pageData[path].visits++;
            pageData[path].totalDuration += session.durationSeconds;
        });
    });

    const data = Object.entries(pageData).map(([page, d]) => ({
        page,
        visits: d.visits,
        avgDuration: d.totalDuration / d.visits
    }));
    
    const margin = {top: 20, right: 50, bottom: 50, left: 60};
    const width = container.clientWidth - margin.left - margin.right;
    const height = container.clientHeight - margin.top - margin.bottom;

    const svg = d3.select(container).append("svg")
        .attr("width", width + margin.left + margin.right)
        .attr("height", height + margin.top + margin.bottom)
      .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    // Scales
    const x = d3.scaleBand()
        .range([ 0, width ])
        .domain(data.map(d => d.page))
        .padding(0.2);

    const y0 = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.visits)])
        .range([ height, 0 ]);

    const y1 = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.avgDuration)])
        .range([ height, 0 ]);

    // Axes
    svg.append("g").attr("class", "chart-axis").attr("transform", `translate(0, ${height})`).call(d3.axisBottom(x))
        .selectAll("text")
        .attr("transform", "translate(-10,0)rotate(-45)")
        .style("text-anchor", "end");
        
    svg.append("g").attr("class", "chart-axis").call(d3.axisLeft(y0));
    svg.append("g").attr("class", "chart-axis").attr("transform", `translate(${width}, 0)`).call(d3.axisRight(y1));
    
    // Bars for visits
    svg.selectAll(".bar")
        .data(data)
        .join("rect")
        .attr("class", "bar")
        .attr("x", d => x(d.page))
        .attr("y", d => y0(d.visits))
        .attr("width", x.bandwidth())
        .attr("height", d => height - y0(d.visits))
        .attr("fill", "#6366f1"); // indigo-500

    // Line for average duration
    svg.append("path")
        .datum(data)
        .attr("class", "line-chart-line")
        .attr("d", d3.line()
            .x(d => x(d.page) + x.bandwidth() / 2)
            .y(d => y1(d.avgDuration))
        );

    // Dots for line chart
    svg.selectAll(".dot")
        .data(data)
        .join("circle")
        .attr("class", "line-chart-dot")
        .attr("cx", d => x(d.page) + x.bandwidth() / 2)
        .attr("cy", d => y1(d.avgDuration))
        .attr("r", 4);
}
