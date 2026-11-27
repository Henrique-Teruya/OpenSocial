# Compare video performance

Compare views, likes and comments across all videos. The default period covers today and the previous 29 days in the studio time zone.

![Dashboard showing video trends, subscribers and views by social network](../media/analytics.webp)

## In the studio

1. Open **Analytics**. Use **Rede** (network), **Conta** (account), **Data inicial** (start date) and **Data final** (end date) to filter the charts.
2. Use the control below a line chart to inspect a date. Each point sums the latest count measured for each video up to that date in the selected period. Each network chart also shows followers or subscribers on the right axis. Use the selector above the chart to switch between accounts on the same network.
3. The bar chart ranks networks by the sum of the latest view count measured for each video in the period. Open a specific video in **Publicações** or **Calendário** to see its totals.

## API and MCP

`analytics_overview` returns daily trends and rankings. `analytics_list` reads per-publication measurements, and `analytics_csv` exports measurements with the supplied filters.

## Check the result

Follower history starts with the first authorized collection. A dash indicates unavailable data. Zero represents a count reported by the platform.
