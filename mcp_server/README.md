# WealthOS MCP server

Use WealthOS from Claude Desktop, ChatGPT or any other MCP client. You can
ask for today's model picks and the market regime, describe a strategy and
backtest it, save it to *My strategies*, check your paper portfolio, and
place paper orders.

The server runs on your own computer. It talks to the WealthOS API with a
personal access token, so it can do what you can do in the app. It cannot
change your password, manage tokens or touch broker keys. Every order is a
**paper** order and never reaches a broker.

## 1. Create a token

In WealthOS, open **Settings → AI assistants**, name the token (for example
"Claude Desktop") and copy it. It starts with `wos_` and is shown only once.
You can revoke it there at any time.

## 2. Install

```bash
cd mcp_server
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## 3. Add it to Claude Desktop

Open *Settings → Developer → Edit config* and add:

```json
{
  "mcpServers": {
    "wealthos": {
      "command": "/absolute/path/to/mcp_server/.venv/bin/python",
      "args": ["/absolute/path/to/mcp_server/wealthos_mcp.py"],
      "env": {
        "WEALTHOS_API_URL": "http://127.0.0.1:8010",
        "WEALTHOS_TOKEN": "wos_paste_your_token_here"
      }
    }
  }
}
```

Use your deployed API's URL instead of `127.0.0.1` to reach the hosted app.
Restart Claude Desktop, and WealthOS appears among the tools.

## Tools

| Tool | What it does |
|---|---|
| `get_model_picks` | Today's NIFTY 100 ranking, with ranges, stops, targets and reasons |
| `get_market_regime` | Calm, normal or stress, with probabilities and the exposure it implies |
| `get_quote` | Latest (delayed) quote for a stock or index |
| `search_stocks` | Find stocks by symbol or name |
| `draft_strategy` | A plain-English idea turned into rules; tests and saves nothing |
| `backtest_strategy` | Backtest a description or a saved strategy over 1, 2 or 5 years |
| `save_strategy` | Save a described strategy to *My strategies* |
| `list_my_strategies` | Your saved strategies and their last backtests |
| `list_paper_deployments` | Strategies running on paper: value, P&L, positions, runs |
| `get_paper_portfolio` | Cash, holdings and positions in your paper account |
| `place_paper_order` | A paper market order; it previews first and needs `confirm=true` |

## Try asking

- "What are WealthOS's top five picks today, and why?"
- "Backtest buying RELIANCE and INFY when RSI is below 30 and the price is above the 200-day average, with a 6% stop."
- "Save that strategy, then show me my strategies."
- "Buy 5 TCS on paper." (It shows a preview and asks before placing.)

## Tests

```bash
.venv/bin/pip install pytest
.venv/bin/python -m pytest test_wealthos_mcp.py
```
