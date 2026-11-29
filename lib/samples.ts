export interface Sample {
  id: string;
  title: string;
  meetingDate: string;
  transcript: string;
}

export const SAMPLES: Sample[] = [
  {
    id: "launch",
    title: "Checkout launch sync",
    meetingDate: "2026-11-30",
    transcript: `[00:00] Amaka: Thanks everyone. Goal today is to lock the plan for the checkout launch on December 10.
[00:12] Tunde: The payment webhook still fails on retries. I'll fix the webhook retry bug by Wednesday.
[00:31] Amaka: Good. Sarah, can you update the pricing page copy by Friday?
[00:40] Sarah: Yes. I'll also send the launch email draft to legal by next Tuesday.
[01:05] David: QA is blocked until staging has the new build. I will deploy the release candidate to staging tomorrow.
[01:20] Amaka: Let's make sure support knows what's coming. I'll brief the support team by end of the week.
[01:38] Tunde: We should load test checkout before launch.
[01:45] David: I can run the load test on December 7.
[01:58] Amaka: Great, that's everything. Thanks all.`,
  },
  {
    id: "onboarding",
    title: "Client onboarding call",
    meetingDate: "2026-11-30",
    transcript: `Chidi: Welcome to the onboarding call. We need your data migrated before the January payroll run.
Grace: Understood. I'll export last year's payroll records by Thursday.
Chidi: Thanks. I will set up your company workspace today.
Grace: Who handles staff training on our side?
Chidi: Ifeoma will run the staff training session next week.
Ifeoma: Yes, and I'll send the training invite to all managers by tomorrow.
Grace: Perfect. Chidi, can you share the data import template by end of day?
Chidi: Sure, no problem.`,
  },
  {
    id: "retro",
    title: "Sprint retro",
    meetingDate: "2026-11-30",
    transcript: `Musa: Retro time. What slowed us down this sprint?
Lena: Flaky end-to-end tests. I'll quarantine the three flaky tests by Wednesday.
Musa: Code reviews also sat for days. Let's agree a 24-hour review rule. I'll write the rule up in the team handbook by Friday.
Kofi: Deploys were manual and slow. I'm going to automate the staging deploy in 2 weeks.
Lena: Kofi, can you also add Slack alerts for failed builds by next Monday?
Kofi: Yes, will do.
Musa: Someone should look at our cloud bill at some point.`,
  },
];
