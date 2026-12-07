---
title: "A short, specific title — what the reader is trying to fix"
description: "One or two sentences. This is what shows on /blog and in Google's result, so write it for a person, not for a keyword."
author: "Team"
date: 2026-01-01
tags: ["example"]
draft: true
---

<!--
  NOT A POST. This file starts with an underscore, and the loader in
  src/content.config.ts matches `**/[^_]*.md`, so it is skipped: it will never
  appear on /blog and never be built, whatever `draft` says.

  It is here for two reasons.

  FIRST, IT KEEPS THIS FOLDER ALIVE. Git does not track empty directories. The
  three posts that used to be here were the website starter's samples — hiring
  a contractor, calling a plumber, spring landscaping — and deleting them left
  src/content/blog/ with nothing in it, which took the directory with it and
  left the loader's `base` pointing at a path that does not exist.

  SECOND, IT WRITES DOWN THE FRONTMATTER so the next person does not have to
  read the schema to find out what is required. Every field above except
  `author`, `tags` and `draft` is mandatory; those three have defaults.

  - `date` is a real date, not a string. 2026-01-01, no quotes.
  - `draft: true` keeps a post out of the build entirely. Remove the line or
    set it false to publish. There is no preview of a draft — it simply is not
    there.
  - `tags` show on the post. Keep them few and real; two or three is plenty.

  TO WRITE ONE: copy this file to a new name WITHOUT the leading underscore,
  named for the URL you want — why-your-band-saw-stopped-cutting-straight.md
  becomes /blog/why-your-band-saw-stopped-cutting-straight.

  There is a list of topics agreed with the client, with a recommended first
  three. The band saw post is first on it for a reason: somebody searches that
  at seven in the morning with a saw down, and /services/request is already
  built to catch them.
-->

Body goes here, in Markdown. Write it the way the territory managers talk —
the rest of this site is written in plain words and short sentences, and a
blog post that suddenly reads like a brochure will stand out badly.

## Subheadings are h2

The page renders the title as the h1, so start at `##` and never use `#` in
the body. Keep the first paragraph doing real work: a reader who stops after
two sentences should still have learned the thing they came for.
