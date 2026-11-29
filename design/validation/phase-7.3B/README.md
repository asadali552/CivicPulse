# Phase 7.3B browser validation

| Screen | 1440 × 900 | 390 × 844 |
| --- | --- | --- |
| Community | [Desktop feed](community-1440x900.png) | [Mobile feed](community-390x844.png) |
| City impact | [Desktop charts](activity-1440x900.png) | [Mobile charts](activity-390x844.png) |
| Leaderboard | [Desktop rankings](leaderboard-1440x900.png) | [Mobile rankings](leaderboard-390x844.png) |
| Resolutions | [Desktop gallery](resolutions-1440x900.png) | [Mobile gallery](resolutions-390x844.png) |
| My activity | [Citizen comments](my-activity-1440x900.png) | |
| Account | [Citizen dropdown](account-1440x900.png) | [Authority sheet](account-390x844.png) |

Chrome checks also covered 1280 × 800, 768 × 1024 and 375 × 812. Community and Activity were compared against their approved desktop and mobile crops. The chart uses actual monthly buckets. Community side panels appear when there are local posts to show. The account menu includes verified role and authorized access. The current account API has no profile or settings screens.

The screenshots use isolated records persisted to a local MongoDB replica set through the same app and APIs. National and department scores are derived from those fixture records. The evidence panel shows an explicit missing state when a record lacks photography. The test photo is [Potholes.jpg by Matt RF Webb](https://commons.wikimedia.org/wiki/File:Potholes.jpg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), used only in validation.

The browser exercise covered guest browsing and tracking, filter navigation, registered citizen sign-in continuation, photo publishing, editing posts and comments, replies, likes, saves, clipboard sharing, personal activity, scoped official publication, account navigation, content reporting and authorized moderation. Local filesystem storage was used for test photos. Production Cloudinary and native operating-system share sheets were outside this run.
