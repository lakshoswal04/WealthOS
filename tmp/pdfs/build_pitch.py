from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import simpleSplit
from pathlib import Path

out = Path('output/pdf/WealthOS_Pitch.pdf')
out.parent.mkdir(parents=True, exist_ok=True)
c = canvas.Canvas(str(out), pagesize=(960,540))
navy, white, muted, mint = map(HexColor, ['#101D2C','#F8FAF8','#BDC8CE','#59D6B0'])

def page(title, subtitle, items, foot=''):
    c.setFillColor(navy); c.rect(0,0,960,540,fill=1,stroke=0)
    c.setFillColor(mint); c.setFont('Helvetica-Bold',12); c.drawString(56,495,'WEALTHOS')
    c.setFillColor(white); c.setFont('Helvetica-Bold',30)
    y=447
    for line in simpleSplit(title,'Helvetica-Bold',30,840): c.drawString(56,y,line); y-=37
    if subtitle:
        c.setFillColor(muted); c.setFont('Helvetica',17)
        for line in simpleSplit(subtitle,'Helvetica',17,840): c.drawString(56,y-7,line); y-=23
    y-=35
    for head, body in items:
        c.setFillColor(mint); c.setFont('Helvetica-Bold',17); c.drawString(58,y,head)
        y-=25; c.setFillColor(white); c.setFont('Helvetica',16)
        for line in simpleSplit(body,'Helvetica',16,820): c.drawString(58,y,line); y-=21
        y-=19
    c.setFillColor(muted); c.setFont('Helvetica',9)
    for i,line in enumerate(simpleSplit(foot,'Helvetica',9,830)): c.drawString(56,31-i*11,line)
    c.drawRightString(905,30,str(c.getPageNumber())); c.showPage()

page('Understand your money. Plan with confidence.','WealthOS: portfolio intelligence for Indian investors', [('A working research prototype','Portfolio analysis, understandable AI, and paper trading in one workspace.')], 'Presented by Laksh | Academic prototype | November 2026')
page('The problem','Investing is easier to start than it is to understand.', [('Money is scattered','People hold investments across accounts and apps, making the full picture hard to see.'),('Risk is often hidden','Several holdings can depend on the same sector or stock. Returns alone do not show that risk.'),('Goals feel disconnected','Investors need to understand how today\'s portfolio relates to a future goal.')])
page('The solution','WealthOS turns portfolio data into a clear review.', [('See','Import holdings and view value, allocation and concentration.'),('Understand','Explore a health score, risk measures and explanations grounded in portfolio data.'),('Practice','Test ideas and follow a model portfolio with paper money.')])
page('A simple user journey','Designed around one useful portfolio review.', [('1. Add holdings','Import a CSV or connect a supported Upstox account.'),('2. Review risk','See portfolio concentration, historical risk and the assumptions behind the numbers.'),('3. Ask and explore','Ask the Copilot questions and test goal scenarios. Paper orders stay simulated.')])
page('What we have built','A broad prototype, with real work still needed before launch.', [('Working foundations','Portfolio analytics, goals, screeners, market tools, AI chat and paper trading.'),('Research models','Stock ranking, volatility estimates and market-condition models, with documented tests.'),('Current limits','Paper trading only. Broader account coverage, real-user validation and production testing remain.')], 'Source: WealthOS repository, README and documentation.')
page('Market opportunity','India has a large and growing base of investors.', [('22.5 crore','Demat accounts at the end of March 2026. Accounts are not unique people.'),('Rs 83.39 lakh crore','Indian mutual fund assets under management at the end of October 2026.'),('The opening','Help investors understand risk and goals as their investments grow.')], 'Sources: SEBI Annual Report 2025-26; AMFI October 2026 industry data. Market size is context, not revenue opportunity.')
page('Competition and our focus','INDmoney and brokers already offer powerful investing tools.', [('Established alternatives','INDmoney offers aggregation, portfolio analytics and AI access. Brokers offer execution and distribution.'),('Our proposed focus','A clear, broker-friendly portfolio risk review, with explanations, scenarios and paper testing.'),('What must be proven','Users must find the review more useful and return often enough to pay for it.')], 'Source: indmoney.com/features and indmoney.com/mcp. Differentiation is a hypothesis.')
page('Business model','Start with a free review and test paid features.', [('Free','Portfolio import and a basic health and concentration review.'),('Pro subscription','Advanced scenarios, deeper analysis and recurring reports. Test Rs 199-499 per month.'),('Business customers','Explore advisor or wealth-platform subscriptions for client reports and analytics.')], 'Proposed pricing and revenue streams are hypotheses. No customer or revenue figures are claimed.')
page('Illustrative revenue','Simple subscription scenarios show the potential scale.', [('1,000 paying users','At Rs 299 per month: Rs 2.99 lakh monthly and Rs 35.88 lakh annualized revenue.'),('10,000 paying users','At the same price: Rs 29.9 lakh monthly and Rs 3.59 crore annualized revenue.'),('What this excludes','Taxes, discounts, churn, acquisition, infrastructure and support costs.')], 'Illustration only. Assumes all users pay every month; not a forecast or evidence of traction.')
page('Go to market','Find the first users before spending heavily on growth.', [('Pilot','Interview 20-30 investors and observe their first portfolio review.'),('Learn','Measure completed imports, useful insights, repeat visits and willingness to pay.'),('Expand','Use investor communities, educational content and advisor partnerships after retention improves.')])
page('Scale in stages','Build trust and coverage as demand becomes clear.', [('Next 3 months','Improve onboarding, validate with pilot users and fix reliability gaps.'),('3-12 months','Test subscriptions, improve account coverage and deliver useful recurring reports.'),('After validation','Explore advisor tools and broader distribution. Fund growth from measured retention and unit economics.')], 'Indicative plan, subject to funding, user feedback and technical feasibility.')
page('Responsible launch','Trust is a product requirement.', [('Data and security','Use consent, protect account credentials, test access controls and communicate data freshness.'),('Model honesty','Synthetic investor-model results and historical stock backtests do not prove future performance.'),('Regulatory review','Obtain specialist advice before commercial recommendations or personalized investment advice.')], 'Sources: project limitations and SEBI investment adviser and research analyst regulations.')
page('The next step','We are looking for feedback and pilot partners.', [('Investors','Try the portfolio review and tell us what is useful or confusing.'),('Advisors and mentors','Help validate the workflow, product boundaries and customer need.'),('Goal','Turn a research prototype into a trusted product people choose to use.')], 'Contact and funding ask can be added by the presenter.')
page('Sources and project evidence','Figures and claims used in this pitch.', [('Market','sebi.gov.in: Annual Report 2025-26; amfiindia.com/articles/indian-mutual'),('Competition','indmoney.com/features and indmoney.com/mcp'),('Prototype','WealthOS README.md, docs/limitations.md and docs/swing-models.md in the project repository.')], 'All prices, timelines and revenue examples are proposed assumptions, not established results.')
c.save()
print(out.resolve())
