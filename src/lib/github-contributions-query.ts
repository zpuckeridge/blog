/**
 * Created*Contribution types expose `url`, not `id`.
 * Selecting `id` makes GitHub reject the whole contributions query.
 */
export const GITHUB_CONTRIBUTIONS_QUERY = `
      query($username: String!, $from: DateTime!, $to: DateTime!, $graphFrom: DateTime!, $graphTo: DateTime!) {
        user(login: $username) {
          id
          calendar: contributionsCollection {
            contributionCalendar {
              weeks {
                contributionDays {
                  date
                  contributionCount
                  color
                }
              }
            }
          }
          activity: contributionsCollection(from: $graphFrom, to: $graphTo) {
            commitContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner owner { login } name }
              contributions(first: 100) {
                totalCount
                nodes { url occurredAt commitCount }
              }
              earlier: contributions(last: 100) {
                nodes { url occurredAt commitCount }
              }
            }
            issueContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { url occurredAt } }
              earlier: contributions(last: 100) { nodes { url occurredAt } }
            }
            pullRequestContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { url occurredAt } }
              earlier: contributions(last: 100) { nodes { url occurredAt } }
            }
            pullRequestReviewContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { url occurredAt } }
              earlier: contributions(last: 100) { nodes { url occurredAt } }
            }
          }
          yearStats: contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
            commitContributionsByRepository(maxRepositories: 100) {
              contributions { totalCount }
            }
          }
        }
      }
    `;
