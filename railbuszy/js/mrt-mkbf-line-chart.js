// mkbf-line-chart.js
// Renders a line chart for MRT MKBF (Mean Distance Travelled between Delays > 5 min)

const mkbfDataMrt = [
  {
    line: "NSL",
    color: "#e1251b",
    data: [
      { month: "Dec-25", value: 1100000 },
      { month: "Jan-26", value: 1240000 },
      { month: "Feb-26", value: 1240000 },
      { month: "Mar-26", value: 1240000 },
      { month: "Apr-26", value: 1420000 },
      { month: "May-26", value: 1650000 },
      { month: "Jun-26", value: 1650000 },
      { month: "Jul-26", value: 1650000 },
      { month: "Aug-26", value: 1650000 },
      { month: "Sep-26", value: 2480000 },
      { month: "Oct-26", value: 2490000 },
      { month: "Nov-26", value: 1990000 }
    ]
  },
  {
    line: "EWL",
    color: "#00953b",
    data: [
      { month: "Dec-25", value: 1270000 },
      { month: "Jan-26", value: 1450000 },
      { month: "Feb-26", value: 1440000 },
      { month: "Mar-26", value: 1450000 },
      { month: "Apr-26", value: 2020000 },
      { month: "May-26", value: 2020000 },
      { month: "Jun-26", value: 2020000 },
      { month: "Jul-26", value: 2020000 },
      { month: "Aug-26", value: 2520000 },
      { month: "Sep-26", value: 3360000 },
      { month: "Oct-26", value: 3360000 },
      { month: "Nov-26", value: 5050000 }
    ]
  },
  {
    line: "NEL",
    color: "#9e28b5",
    data: [
      { month: "Dec-25", value: 2200000 },
      { month: "Jan-26", value: 2210000 },
      { month: "Feb-26", value: 4420000 },
      { month: "Mar-26", value: 4450000 },
      { month: "Apr-26", value: 4450000 },
      { month: "May-26", value: 4460000 },
      { month: "Jun-26", value: 4460000 },
      { month: "Jul-26", value: 4470000 },
      { month: "Aug-26", value: 4480000 },
      { month: "Sep-26", value: 4500000 },
      { month: "Oct-26", value: 4510000 },
      { month: "Nov-26", value: 4520000 }
    ]
  },
  {
    line: "CCL",
    color: "#ff9e18",
    data: [
      { month: "Dec-25", value: 2460000 },
      { month: "Jan-26", value: 1830000 },
      { month: "Feb-26", value: 1800000 },
      { month: "Mar-26", value: 2370000 },
      { month: "Apr-26", value: 2360000 },
      { month: "May-26", value: 2370000 },
      { month: "Jun-26", value: 2400000 },
      { month: "Jul-26", value: 2450000 },
      { month: "Aug-26", value: 2510000 },
      { month: "Sep-26", value: 2570000 },
      { month: "Oct-26", value: 1970000 },
      { month: "Nov-26", value: 2020000 }
    ]
  },
  {
    line: "DTL",
    color: "#0055b8",
    data: [
      { month: "Dec-25", value: 2790000 },
      { month: "Jan-26", value: 2790000 },
      { month: "Feb-26", value: 2800000 },
      { month: "Mar-26", value: 2100000 },
      { month: "Apr-26", value: 4200000 },
      { month: "May-26", value: 4200000 },
      { month: "Jun-26", value: 4200000 },
      { month: "Jul-26", value: 4200000 },
      { month: "Aug-26", value: 8370000 },
      { month: "Sep-26", value: 4190000 },
      { month: "Oct-26", value: 4180000 },
      { month: "Nov-26", value: 4180000 }
    ]
  },
  {
    line: "TEL",
    color: "#9d5918",
    data: [
      { month: "Dec-25", value: 325000 },
      { month: "Jan-26", value: 373000 },
      { month: "Feb-26", value: 415000 },
      { month: "Mar-26", value: 374000 },
      { month: "Apr-26", value: 356000 },
      { month: "May-26", value: 355000 },
      { month: "Jun-26", value: 355000 },
      { month: "Jul-26", value: 373000 },
      { month: "Aug-26", value: 415000 },
      { month: "Sep-26", value: 498000 },
      { month: "Oct-26", value: 439000 },
      { month: "Nov-26", value: 498000 }
    ]
  }
];

function renderMrtMkbfLineChart() {
  const months = mkbfDataMrt[0].data.map(d => d.month);
  const datasets = mkbfDataMrt.map(line => ({
    label: line.line,
    data: line.data.map(d => d.value),
    borderColor: line.color,
    backgroundColor: line.color + '33', // semi-transparent fill
    tension: 0.3,
    fill: false,
    pointRadius: 4,
    pointHoverRadius: 6,
    borderWidth: 3
  }));

  const isDark = document.body.classList.contains('dark-mode');
  const canvasBg = isDark ? '#3F3835' : '#fff';

  const chartContainer = document.getElementById('mkbf-line-chart-mrt');

  // Set chart height larger for mobile to ensure all lines are visible
  const isMobile = window.innerWidth < 600;
  const chartHeight = isMobile ? 620 : 600;
  chartContainer.innerHTML = `
    <div style="background:${canvasBg}; border: 1px solid #2b2b2b33; padding:24px 16px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.233), 0 4px 12px rgba(0, 0, 0, 0.1) ; border-radius:24px; margin-top:16px;">
      <canvas id="mkbfChart" width="600" height="${chartHeight}" style="max-width:100%; height:${chartHeight}px;"></canvas>
    </div>
  `;

  new Chart(document.getElementById('mkbfChart'), {
    type: 'line',
    data: {
      labels: months,
      datasets: datasets
    },
    options: {
      maintainAspectRatio: !isMobile,
      aspectRatio: isMobile ? undefined : 2.5,
      plugins: {
        legend: { display: true, labels: { color: isDark ? '#fff' : '#222', font: { family: 'Outfit, sans-serif', weight: 'bold' } } },
        title: {
          display: false,
          text: 'Mean Distance Travelled between Delays > 5 min (train-km)\nMRT Lines - 12 Month Moving Average (MMA)',
          color: isDark ? '#fff' : '#222',
          font: { size: 16, family: 'Outfit, sans-serif', weight: 'bold' }
        },
        tooltip: {
          backgroundColor: isDark ? '#222' : '#fff',
          titleColor: isDark ? '#fff' : '#222',
          bodyColor: isDark ? '#fff' : '#222',
          borderColor: isDark ? '#444' : '#ccc',
          borderWidth: 1,
          titleFont: { family: 'Outfit, sans-serif', weight: 'bold' },
          bodyFont: { family: 'Outfit, sans-serif' }
        }
      },
      layout: {
        padding: { left: 8, right: 8, top: 8, bottom: 8 }
      },
      scales: {
        x: {
          grid: { color: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)' },
          border: { color: isDark ? '#444' : '#ccc' },
          ticks: {
            color: isDark ? '#fff' : '#222',
            font: { weight: 'bold', family: 'Outfit, sans-serif' }
          }
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: isDark ? '#fff' : '#222',
            font: { family: 'Outfit, sans-serif' },
            callback: function (value) {
              return value.toLocaleString();
            }
          },
          grid: { color: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)' },
          border: { color: isDark ? '#444' : '#ccc' }
        }
      }
    }
  });
}

(function () {
  if (typeof Chart === 'undefined') {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js';
    script.onload = renderMrtMkbfLineChart;
    document.head.appendChild(script);
  } else {
    renderMrtMkbfLineChart();
  }
})();
