## Overview

A spam filter could be a list of rules written by people: block emails with these words, from these senders. **Machine learning** instead shows a model millions of emails already labelled spam or not, and lets it learn which combinations of signals matter. The model does not decide on its own; it gives each email a score, and a threshold turns scores into decisions. This lesson runs a million emails a day through rules and a learned model, moves the threshold, and then lets the spammers change tactics.

## How it works

- **Learning from examples:** a model is trained on labelled examples and learns to score new ones. Google says machine learning finds patterns in large data sets that people writing rules might miss, and adapts quickly as spam changes.
- **Scores and thresholds:** a model outputs a score, not a verdict. Every email above the threshold is blocked. At 0.5 the learned model here blocks 99.4% of spam; at 0.9, only 20.2%.
- **False positives:** a filter makes two kinds of mistake: spam that gets through, and good mail that gets blocked. Lowering the threshold trades one for the other; hand-written rules at 0.5 block 15.9% of legitimate mail.
- **Many signals:** every email has thousands of potential signals, Google says, and an email that matches some spammy traits is not necessarily spam. A learned model weighs them together, which is why it separates spam far better than rules.
- **Drift:** the world the model learned from changes. When spammers adapt, their messages score like legitimate mail to a model trained on old examples, and the learned model here falls to blocking 50% of spam.
- **Retraining:** a model must keep learning from new labelled examples. Retrained, the filter is back at 99.4%. Gmail added TensorFlow models to catch new categories, such as image-based spam, that older models missed.

## Try it

1. Press play at the defaults: hand-written rules, spammers not adapting, threshold 0.5. **Spam blocked** reads 84.1% and **Good mail blocked** 15.87%.
2. Set **Model** to Learned from examples. **Spam blocked** rises to 99.4% and **Good mail blocked** falls to 0.62%.
3. Set **Spammers adapt** to yes. **Spam blocked** falls to 50% and **Spam in inboxes a day** to 250,000.
4. Set **Retrain on new examples** to yes. **Spam blocked** is back at 99.4%.
5. Set **Block above score** to 0.7. **Spam blocked** falls to 79.8% while **Good mails lost a day** falls to 8.
6. Set **Block above score** to 0.9. **Spam blocked** falls to 20.2%.

## Model limits

Spam and legitimate scores are two bell curves with made-up centres and the same spread; real score distributions are lopsided and change daily. Half of all email is assumed to be spam. Retraining fully undoes the spammers' adaptation at once, which real retraining does not. These numbers illustrate the trade-offs and are not Gmail's.

## Sources

- [Google Workspace Blog: Ridding Gmail of 100 million more spam messages with TensorFlow (2019)](https://workspace.google.com/blog/product-announcements/ridding-gmail-of-100-million-more-spam-messages-with-tensorflow): ML models with other protections block more than 99.9% of spam, phishing and malware; TensorFlow blocks about 100 million more spam messages a day; image-based messages, hidden embedded content, newly created domains; thousands of potential signals per email; spammy characteristics do not necessarily mean spam; personalisation per user; catching what slips through the last 0.1% without blocking important messages
- [Google for Developers: Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml): guidance on starting with simple heuristics, training on fresh data and monitoring models as the world changes
- [Google Machine Learning Crash Course: Dividing the original dataset](https://developers.google.com/machine-learning/crash-course/overfitting/dividing-datasets): training, validation and test sets; evaluating on examples the model was not trained on
