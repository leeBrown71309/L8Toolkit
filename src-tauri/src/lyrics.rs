//! The lyrics of what plays, for the desktop's lyrics widgets. They come from
//! LRCLIB (open, no account and no key), which gets the title, the artist, the
//! album and the length of the song. Translating is a second step, asked for
//! widget by widget: only then do the lines go to Google Translate.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::web_client::{client, find_json, read_json};

const EXACT_URL: &str = "https://lrclib.net/api/get";
const SEARCH_URL: &str = "https://lrclib.net/api/search";
/// The address Google's own page widgets use. It is not a documented service:
/// it may change, or refuse too many requests. Everything about it is in
/// `translate_chunk`, so another one can take its place.
const TRANSLATE_URL: &str = "https://translate.googleapis.com/translate_a/single";
/// What lyrics can be translated into (same list in desktop-section.tsx).
const LANGUAGES: [&str; 13] = ["fr", "en", "es", "pt", "de", "it", "nl", "ar", "tr", "ru", "ja", "ko", "zh-CN"];

/// Two versions of a song this close share their timing.
const SAME_LENGTH_MS: u64 = 3_000;
/// Further than that, it is another version: live, extended...
const CLOSE_LENGTH_MS: u64 = 30_000;
/// A silence that long between two lines is shown as one.
const LONG_SILENCE_MS: u64 = 6_000;
const MAX_FIELD_LENGTH: usize = 200;
const MAX_LINES: usize = 600;
const MAX_LINE_LENGTH: usize = 400;
/// Letters sent at once for a translation.
const MAX_CHUNK_LENGTH: usize = 3_500;
/// Songs remembered until the app closes.
const MAX_KEPT: usize = 80;

/// What is looked for, as the player tells it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackQuery {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// 0 when the player does not say.
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub at_ms: u64,
    /// Empty between two verses.
    pub text: String,
    /// When each word is sung; empty when only the line is timed.
    pub words: Vec<LyricWord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub at_ms: u64,
    pub end_ms: u64,
    /// With the space that follows it.
    pub text: String,
}

impl LyricLine {
    fn new(at_ms: u64, text: String) -> Self {
        Self { at_ms, text, words: Vec::new() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    /// Each line comes with its time.
    pub synced: bool,
    pub instrumental: bool,
    pub lines: Vec<LyricLine>,
}

/// A language, and the lines to put in it.
type TranslationKey = (String, Vec<String>);

impl Lyrics {
    fn has_words(&self) -> bool {
        self.lines.iter().any(|line| !line.words.is_empty())
    }
}

/// Both locks are held while a service answers: the widgets of several
/// screens, which ask together, make one request.
#[derive(Default)]
pub struct LyricsService {
    found: tauri::async_runtime::Mutex<HashMap<TrackQuery, Option<Lyrics>>>,
    translated: tauri::async_runtime::Mutex<HashMap<TranslationKey, Option<Vec<String>>>>,
}

// ---------- Names ----------

/// What video titles add to a song's name.
const TITLE_NOISE: [&str; 13] =
    ["official", "video", "audio", "lyric", "visuali", "clip", "remaster", "hd", "4k", "hq", "m/v", "mv", "paroles"];

const OPENINGS: [(char, char); 3] = [('(', ')'), ('[', ']'), ('【', '】')];

/// "Song (Official Video) [4K]" -> "Song"; "(Live)" or "(Part II)" stay, they tell versions apart.
fn clean_title(title: &str) -> String {
    let mut kept = title.to_string();
    for (open, close) in OPENINGS {
        let mut from = 0;
        while let Some(start) = kept[from..].find(open).map(|at| at + from) {
            let Some(end) = kept[start..].find(close).map(|at| at + start + close.len_utf8()) else { break };
            let inside = kept[start..end].to_lowercase();
            let guest = inside[open.len_utf8()..].starts_with("feat") || inside[open.len_utf8()..].starts_with("ft");
            if guest || TITLE_NOISE.iter().any(|noise| inside.contains(noise)) {
                kept.replace_range(start..end, "");
                from = start;
            } else {
                from = end;
            }
        }
    }
    let without_guests = [" feat. ", " feat ", " ft. ", " ft "]
        .iter()
        .filter_map(|mark| kept.to_lowercase().find(mark))
        // Lowercasing can move a byte in rare alphabets: never cut inside a letter.
        .filter(|at| kept.is_char_boundary(*at))
        .min()
        .map_or(kept.as_str(), |at| &kept[..at]);
    without_guests.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// "Artist - Topic", "ArtistVEVO": the names of music channels.
fn clean_artist(artist: &str) -> String {
    let name = artist.trim();
    let name = name.strip_suffix(" - Topic").unwrap_or(name);
    name.strip_suffix("VEVO").or_else(|| name.strip_suffix("Vevo")).unwrap_or(name).trim().to_string()
}

/// The first of several artists.
fn main_artist(artist: &str) -> &str {
    let end = [", ", "; ", " & ", " x ", " feat", " ft"].iter().filter_map(|mark| artist.find(mark)).min();
    artist[..end.unwrap_or(artist.len())].trim()
}

/// Titles and artists to look for, the most likely first.
fn candidates(track: &TrackQuery) -> Vec<(String, String)> {
    let title = clean_title(&track.title);
    let artist = clean_artist(&track.artist);
    let mut all = vec![(title.clone(), artist.clone()), (title.clone(), main_artist(&artist).to_string())];
    // Videos are named "Artist - Title", whoever published them.
    if let Some((before, after)) = title.split_once(" - ") {
        all.push((after.trim().to_string(), main_artist(before).to_string()));
        all.push((before.trim().to_string(), main_artist(after).to_string()));
    }
    let mut kept: Vec<(String, String)> = Vec::new();
    for (title, artist) in all {
        if !title.is_empty()
            && !artist.is_empty()
            && !kept.iter().any(|known| *known == (title.clone(), artist.clone()))
        {
            kept.push((title, artist));
        }
    }
    kept
}

/// Letters and digits only, to compare names written differently.
fn bare(name: &str) -> String {
    name.chars().filter(|letter| letter.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn same_name(left: &str, right: &str) -> bool {
    let (left, right) = (bare(left), bare(right));
    !left.is_empty() && !right.is_empty() && (left.contains(&right) || right.contains(&left))
}

// ---------- LRCLIB ----------

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    artist_name: String,
    /// Seconds.
    #[serde(default)]
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    synced_lyrics: Option<String>,
    /// LRCLIB's own format, which can time every word.
    #[serde(default)]
    lyricsfile: Option<String>,
}

impl Record {
    /// How far its length is from the song's; 0 when one of them is unknown.
    fn length_gap(&self, duration_ms: u64) -> u64 {
        match self.duration {
            Some(seconds) if seconds > 0.0 && duration_ms > 0 => ((seconds * 1000.0) as u64).abs_diff(duration_ms),
            _ => 0,
        }
    }

    fn lyrics(&self, duration_ms: u64) -> Option<Lyrics> {
        let same_length = self.length_gap(duration_ms) <= SAME_LENGTH_MS;
        if let Some(lines) = self.lyricsfile.as_deref().filter(|_| same_length).and_then(parse_worded) {
            return Some(Lyrics { synced: true, instrumental: false, lines });
        }
        let timed = self.synced_lyrics.as_deref().map(parse_timed).filter(|lines| !lines.is_empty());
        if let Some(lines) = timed {
            if same_length {
                return Some(Lyrics { synced: true, instrumental: false, lines });
            }
            // Another version: its words are right, its times are not.
            let lines = lines.into_iter().map(|line| LyricLine::new(0, line.text)).collect();
            return Some(Lyrics { synced: false, instrumental: false, lines });
        }
        let plain = self.plain_lyrics.as_deref().map(parse_plain).filter(|lines| !lines.is_empty());
        if let Some(lines) = plain {
            return Some(Lyrics { synced: false, instrumental: false, lines });
        }
        self.instrumental.then(|| Lyrics { synced: false, instrumental: true, lines: Vec::new() })
    }
}

/// The best of what a search found: timed, word by word if possible, and of the same length first.
fn choose(records: &[Record], title: &str, artist: &str, duration_ms: u64) -> Option<Lyrics> {
    records
        .iter()
        .filter(|record| same_name(&record.track_name, title) && same_name(&record.artist_name, artist))
        .filter(|record| record.length_gap(duration_ms) <= CLOSE_LENGTH_MS)
        .filter_map(|record| {
            let lyrics = record.lyrics(duration_ms)?;
            let exact = bare(&record.track_name) == bare(title);
            let gap = record.length_gap(duration_ms);
            Some(((!lyrics.synced, !lyrics.has_words(), lyrics.instrumental, !exact, gap), lyrics))
        })
        .min_by_key(|(rank, _)| *rank)
        .map(|(_, lyrics)| lyrics)
}

fn shortened(text: &str, length: usize) -> String {
    text.trim().chars().take(length).collect()
}

/// "01:23.45" in milliseconds; None for anything else ("ar:Someone").
fn parse_time(stamp: &str) -> Option<u64> {
    let (minutes, rest) = stamp.split_once(':')?;
    let (seconds, fraction) = rest.split_once(['.', ':']).unwrap_or((rest, ""));
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    if !digits(minutes) || !digits(seconds) || !(fraction.is_empty() || digits(fraction)) {
        return None;
    }
    let thousandths: u64 = format!("{fraction:0<3}").get(..3)?.parse().ok()?;
    let minutes: u64 = minutes.parse().ok()?;
    let seconds: u64 = seconds.parse().ok()?;
    minutes.checked_mul(60_000)?.checked_add(seconds.checked_mul(1000)?)?.checked_add(thousandths)
}

/// Some files also time each word: "<01:23.45>word".
fn without_word_times(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        let Some(end) = rest[start..].find('>').map(|at| at + start) else { break };
        kept.push_str(&rest[..start]);
        if parse_time(&rest[start + 1..end]).is_none() {
            kept.push_str(&rest[start..=end]);
        }
        rest = &rest[end + 1..];
    }
    kept.push_str(rest);
    kept.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The LRC format: "[01:23.45]words", several times before a repeated line.
fn parse_timed(text: &str) -> Vec<LyricLine> {
    let mut offset_ms: i64 = 0;
    let mut lines = Vec::new();
    for raw in text.trim_start_matches('\u{feff}').lines() {
        let mut rest = raw.trim();
        let mut times = Vec::new();
        while let Some((stamp, after)) = rest.strip_prefix('[').and_then(|inside| inside.split_once(']')) {
            if let Some(at_ms) = parse_time(stamp.trim()) {
                times.push(at_ms);
            } else if let Some(offset) = stamp.strip_prefix("offset:") {
                offset_ms = offset.trim().parse().unwrap_or(0);
            } else if !times.is_empty() {
                // "[chorus]" after the time: those are words.
                break;
            }
            rest = after.trim_start();
        }
        let text = shortened(&without_word_times(rest), MAX_LINE_LENGTH);
        lines.extend(times.into_iter().map(|at_ms| LyricLine::new(at_ms, text.clone())));
    }
    for line in &mut lines {
        // A positive offset shows the lines sooner.
        line.at_ms = line.at_ms.saturating_add_signed(-offset_ms);
    }
    lines.sort_by_key(|line| line.at_ms);
    lines.dedup_by(|next, previous| next.text.is_empty() && previous.text.is_empty());
    lines.truncate(MAX_LINES);
    if lines.iter().all(|line| line.text.is_empty()) {
        lines.clear();
    }
    lines
}

// ---------- The time of each word ----------

/// A line of a "lyricsfile", with its words.
#[derive(Debug, Default)]
struct WordLine {
    text: String,
    at_ms: u64,
    end_ms: u64,
    words: Vec<(u64, String)>,
}

/// A YAML text on one line: bare, or between quotes.
fn yaml_text(written: &str) -> Option<String> {
    let written = written.trim();
    match written.chars().next() {
        Some('\'') => Some(written.strip_prefix('\'')?.strip_suffix('\'')?.replace("\'\'", "'")),
        // Same escapes as JSON, for what lyrics hold.
        Some('"') => serde_json::from_str(written).ok(),
        Some('|' | '>') => None,
        _ => Some(written.to_string()),
    }
}

/// The part of the format that times words:
/// ```text
/// lines:
/// - text: the kettle
///   start_ms: 1000
///   end_ms: 2000
///   words:
///   - text: 'the '
///     start_ms: 1000
/// ```
/// What is not understood leaves words that do not add up: the line is then timed as a whole.
fn parse_word_times(file: &str) -> Vec<WordLine> {
    let mut lines: Vec<WordLine> = Vec::new();
    let mut inside = false;
    let mut line_indent = None;
    for raw in file.lines() {
        let content = raw.trim_start();
        let indent = raw.len() - content.len();
        let entry = content.strip_prefix("- ");
        if indent == 0 && entry.is_none() && !content.is_empty() {
            inside = content.starts_with("lines:");
            continue;
        }
        if !inside {
            continue;
        }
        if entry.is_some() && indent <= *line_indent.get_or_insert(indent) {
            lines.push(WordLine::default());
        }
        let (Some(line), Some((key, value))) = (lines.last_mut(), entry.unwrap_or(content).split_once(':')) else {
            continue;
        };
        match (key, line.words.last_mut()) {
            ("text", _) if entry.is_some() && Some(indent) != line_indent => {
                line.words.push((0, yaml_text(value).unwrap_or_default()));
            }
            ("text", _) if entry.is_some() => line.text = yaml_text(value).unwrap_or_default(),
            ("start_ms", Some((at_ms, _))) => *at_ms = value.trim().parse().unwrap_or(0),
            ("start_ms", None) => line.at_ms = value.trim().parse().unwrap_or(0),
            ("end_ms", None) => line.end_ms = value.trim().parse().unwrap_or(0),
            _ => {}
        }
    }
    lines
}

fn spaced(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl WordLine {
    /// Its words with their ends; none when they are not those of the line, or not in order.
    fn words(&self) -> Vec<LyricWord> {
        let joined: String = self.words.iter().map(|(_, text)| text.as_str()).collect();
        if spaced(&joined) != spaced(&self.text) || !self.words.is_sorted_by_key(|(at_ms, _)| *at_ms) {
            return Vec::new();
        }
        let ends = self.words.iter().skip(1).map(|(at_ms, _)| *at_ms).chain([self.end_ms]);
        let timed = self.words.iter().zip(ends);
        timed
            .map(|((at_ms, text), end_ms)| LyricWord { at_ms: *at_ms, end_ms: end_ms.max(*at_ms), text: text.clone() })
            .collect()
    }
}

/// The lines of a "lyricsfile" whose words are timed. It does not always cut the song into the same
/// lines as the LRC format: one or the other is used, never both. None when words have no times.
fn parse_worded(file: &str) -> Option<Vec<LyricLine>> {
    let timed = parse_word_times(file);
    let mut lines: Vec<LyricLine> = Vec::new();
    let mut silent_from = None;
    for line in timed.iter().filter(|line| !line.text.trim().is_empty()).take(MAX_LINES) {
        if let Some(from) = silent_from.filter(|from| line.at_ms.saturating_sub(*from) >= LONG_SILENCE_MS) {
            lines.push(LyricLine::new(from, String::new()));
        }
        silent_from = (line.end_ms > line.at_ms).then_some(line.end_ms);
        let text = shortened(&spaced(&line.text), MAX_LINE_LENGTH);
        lines.push(LyricLine { words: line.words(), ..LyricLine::new(line.at_ms, text) });
    }
    let sung = lines.iter().filter(|line| !line.text.is_empty()).count();
    let worded = lines.iter().filter(|line| !line.words.is_empty()).count();
    // A few odd lines are timed as a whole; more than that, the file is not what it seems.
    (worded * 2 > sung && lines.is_sorted_by_key(|line| line.at_ms)).then_some(lines)
}

fn parse_plain(text: &str) -> Vec<LyricLine> {
    let lines = text.trim().lines().take(MAX_LINES);
    lines
        .map(|line| LyricLine::new(0, shortened(line, MAX_LINE_LENGTH)))
        .skip_while(|line| line.text.is_empty())
        .collect()
}

async fn look_up(track: &TrackQuery) -> Result<Option<Lyrics>, String> {
    let seconds = track.duration_ms.div_ceil(1000);
    let mut spare = None;
    for (index, (title, artist)) in candidates(track).into_iter().enumerate() {
        let mut query = vec![("track_name", title.clone()), ("artist_name", artist.clone())];
        // The exact entry, by the names the player gives.
        if index == 0 && seconds > 0 {
            let mut exact = query.clone();
            exact.push(("duration", seconds.to_string()));
            if !track.album.trim().is_empty() {
                exact.push(("album_name", shortened(&track.album, MAX_FIELD_LENGTH)));
            }
            let found: Option<Record> = find_json(client()?.get(EXACT_URL).query(&exact)).await?;
            match found.and_then(|record| record.lyrics(track.duration_ms)) {
                Some(lyrics) if lyrics.has_words() => return Ok(Some(lyrics)),
                other => spare = other,
            }
        }
        query.truncate(2);
        let records: Vec<Record> = read_json(client()?.get(SEARCH_URL).query(&query)).await?;
        match choose(&records, &title, &artist, track.duration_ms) {
            Some(lyrics) if lyrics.has_words() => return Ok(Some(lyrics)),
            // Timed line by line: better than words alone.
            Some(lyrics) if lyrics.synced && !spare.as_ref().is_some_and(|known| known.synced) => {
                return Ok(Some(lyrics));
            }
            other => spare = spare.or(other),
        }
        // The right song, even if less well timed: no need to try other names.
        if spare.is_some() {
            break;
        }
    }
    Ok(spare)
}

/// The lyrics of a song; None when nobody wrote them down.
pub async fn find(app: &AppHandle, track: TrackQuery) -> Result<Option<Lyrics>, String> {
    let track = TrackQuery {
        title: shortened(&track.title, MAX_FIELD_LENGTH),
        artist: shortened(&track.artist, MAX_FIELD_LENGTH),
        ..track
    };
    let service = app.state::<LyricsService>();
    let mut found = service.found.lock().await;
    if let Some(known) = found.get(&track) {
        return Ok(known.clone());
    }
    let lyrics = look_up(&track).await.inspect_err(|error| log::warn!("Cannot look for the lyrics: {error}"))?;
    if found.len() >= MAX_KEPT {
        found.clear();
    }
    found.insert(track, lyrics.clone());
    Ok(lyrics)
}

// ---------- Translation ----------

/// Lines grouped so that no request is too long.
fn chunks(lines: &[String]) -> Vec<&[String]> {
    let mut all = Vec::new();
    let mut start = 0;
    let mut length = 0;
    for (index, line) in lines.iter().enumerate() {
        let added = line.chars().count() + 1;
        if index > start && length + added > MAX_CHUNK_LENGTH {
            all.push(&lines[start..index]);
            start = index;
            length = 0;
        }
        length += added;
    }
    if start < lines.len() {
        all.push(&lines[start..]);
    }
    all
}

/// The answer is `[[["translated", "original", ...], ...], null, "en", ...]`:
/// pieces to put end to end, then the language that was recognized.
fn read_translation(answer: &Value, count: usize) -> Result<(Vec<String>, String), String> {
    let pieces = answer.get(0).and_then(Value::as_array).ok_or("no translation in the answer")?;
    let whole: String = pieces.iter().filter_map(|piece| piece.get(0).and_then(Value::as_str)).collect();
    let lines: Vec<String> = whole.trim_end_matches('\n').split('\n').map(|line| line.trim().to_string()).collect();
    if lines.len() != count {
        return Err(format!("{} lines came back for {count}", lines.len()));
    }
    let source = answer.get(2).and_then(Value::as_str).unwrap_or_default();
    Ok((lines, source.to_string()))
}

async fn translate_chunk(lines: &[String], language: &str) -> Result<(Vec<String>, String), String> {
    let query = [("client", "gtx"), ("sl", "auto"), ("tl", language), ("dt", "t")];
    let body = [("q", lines.join("\n"))];
    let answer: Value = read_json(client()?.post(TRANSLATE_URL).query(&query).form(&body)).await?;
    read_translation(&answer, lines.len())
}

/// "zh-TW" and "zh-CN" are one language here.
fn same_language(left: &str, right: &str) -> bool {
    let main = |code: &str| code.split('-').next().unwrap_or_default().to_lowercase();
    main(left) == main(right)
}

/// The lines in another language, one for one; None when they are in it already.
pub async fn translate(app: &AppHandle, lines: Vec<String>, language: &str) -> Result<Option<Vec<String>>, String> {
    if !LANGUAGES.contains(&language) {
        return Err(format!("\"{}\" is not a language lyrics are translated into", shortened(language, 12)));
    }
    let lines: Vec<String> =
        lines.iter().take(MAX_LINES).map(|line| shortened(&line.replace(['\n', '\r'], " "), MAX_LINE_LENGTH)).collect();
    let service = app.state::<LyricsService>();
    let mut translated = service.translated.lock().await;
    let key = (language.to_string(), lines);
    if let Some(known) = translated.get(&key) {
        return Ok(known.clone());
    }
    let answer = translate_lines(&key.1, language)
        .await
        .inspect_err(|error| log::warn!("Cannot translate the lyrics: {error}"))?;
    if translated.len() >= MAX_KEPT {
        translated.clear();
    }
    translated.insert(key, answer.clone());
    Ok(answer)
}

async fn translate_lines(lines: &[String], language: &str) -> Result<Option<Vec<String>>, String> {
    // A chorus is sent once.
    let mut unique: Vec<String> = Vec::new();
    for line in lines {
        if !line.is_empty() && !unique.contains(line) {
            unique.push(line.clone());
        }
    }
    let mut known: HashMap<&str, String> = HashMap::new();
    for chunk in chunks(&unique) {
        let (answer, source) = translate_chunk(chunk, language).await?;
        if known.is_empty() && same_language(&source, language) {
            return Ok(None);
        }
        known.extend(chunk.iter().map(String::as_str).zip(answer));
    }
    Ok(Some(lines.iter().map(|line| known.get(line.as_str()).cloned().unwrap_or_default()).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Every line of these tests is made up.

    fn track(title: &str, artist: &str) -> TrackQuery {
        TrackQuery { title: title.into(), artist: artist.into(), album: String::new(), duration_ms: 200_000 }
    }

    fn record(title: &str, artist: &str, seconds: f64, synced: Option<&str>) -> Record {
        Record {
            track_name: title.into(),
            artist_name: artist.into(),
            duration: Some(seconds),
            instrumental: false,
            plain_lyrics: Some("one\ntwo".into()),
            synced_lyrics: synced.map(str::to_string),
            lyricsfile: None,
        }
    }

    #[test]
    fn video_titles_become_song_titles() {
        assert_eq!(clean_title("Paper Boats (Official Video) [4K]"), "Paper Boats");
        assert_eq!(clean_title("Paper Boats (feat. Someone)"), "Paper Boats");
        assert_eq!(clean_title("Paper Boats ft. Someone Else"), "Paper Boats");
        assert_eq!(clean_title("Paper Boats (Part II)"), "Paper Boats (Part II)");
        assert_eq!(clean_title("Paper (Boats"), "Paper (Boats");
        assert_eq!(clean_title("【MV】 Kami no Fune"), "Kami no Fune");
    }

    #[test]
    fn channels_become_artists() {
        assert_eq!(clean_artist("The Rooftops - Topic"), "The Rooftops");
        assert_eq!(clean_artist("TheRooftopsVEVO"), "TheRooftops");
        assert_eq!(main_artist("The Rooftops, Someone & Another"), "The Rooftops");
    }

    #[test]
    fn a_video_is_also_looked_for_by_the_names_in_its_title() {
        let names = candidates(&track("The Rooftops - Paper Boats (Lyrics)", "Some Channel"));
        assert!(names.contains(&("Paper Boats".into(), "The Rooftops".into())));
        assert_eq!(names[0].1, "Some Channel");
        assert_eq!(candidates(&track("Paper Boats", "The Rooftops")).len(), 1, "never twice the same request");
        assert!(candidates(&track("Paper Boats", "")).is_empty(), "a title alone finds anything");
    }

    #[test]
    fn times_are_read_in_every_form() {
        assert_eq!(parse_time("01:02.5"), Some(62_500));
        assert_eq!(parse_time("01:02.34"), Some(62_340));
        assert_eq!(parse_time("01:02"), Some(62_000));
        assert_eq!(parse_time("ar:Someone"), None);
        assert_eq!(parse_time("99999999999999999999:00"), None);
    }

    #[test]
    fn timed_lyrics_are_put_in_order() {
        let text =
            "[ar:Someone]\n[00:10.00][00:30.00]the kettle hums\n[00:20.00] <00:20.10>a <00:20.60>bus\n[00:25.00]\n";
        let lines = parse_timed(text);
        let read: Vec<(u64, &str)> = lines.iter().map(|line| (line.at_ms, line.text.as_str())).collect();
        assert_eq!(read, [(10_000, "the kettle hums"), (20_000, "a bus"), (25_000, ""), (30_000, "the kettle hums")]);
        assert_eq!(parse_timed("[offset:500]\n[00:10.00]soon")[0].at_ms, 9_500);
        assert_eq!(parse_timed("[offset:-500]\n[00:10.00]late")[0].at_ms, 10_500);
        assert!(parse_timed("[00:01.00]\n[00:02.00]").is_empty(), "nothing is written there");
    }

    #[test]
    fn the_best_version_is_timed_and_as_long_as_the_song() {
        let timed = Some("[00:01.00]right");
        let live = record("Paper Boats", "The Rooftops", 221.0, Some("[00:09.00]live"));
        let plain = record("Paper Boats", "The Rooftops", 200.0, None);
        let right = record("Paper Boats", "The Rooftops", 201.0, timed);
        let other = record("Paper Planes", "The Rooftops", 200.0, timed);
        let pick = |records: &[Record]| choose(records, "Paper Boats", "the rooftops", 200_000);
        let best = pick(&[live.clone(), plain, right]).expect("found");
        assert_eq!((best.synced, best.lines[0].text.as_str()), (true, "right"));
        let unsure = pick(&[live]).expect("found");
        assert_eq!((unsure.synced, unsure.lines[0].at_ms), (false, 0), "the times of another version are dropped");
        assert_eq!(pick(&[other]), None);
        assert_eq!(pick(&[record("Paper Boats", "The Rooftops", 400.0, timed)]), None, "not this song at all");
    }

    const WORDS: &str = "version: '1.0'
metadata:
  title: x
lines:
- text: it's late
  start_ms: 1004
  end_ms: 2500
  words:
  - text: 'it''s '
    start_ms: 1004
  - text: late
    start_ms: 1600
- text: go
  start_ms: 9000
  end_ms: 9400
  words:
  - text: gone
    start_ms: 9000
- text: home
  start_ms: 9500
  end_ms: 9900
  words:
  - text: home
    start_ms: 9500
plain: it's late";

    #[test]
    fn words_get_their_times() {
        let lines = parse_worded(WORDS).expect("timed");
        let words: Vec<_> = lines[0].words.iter().map(|word| (word.at_ms, word.end_ms, word.text.as_str())).collect();
        assert_eq!(words, [(1004, 1600, "it's "), (1600, 2500, "late")]);
        assert_eq!((lines[1].at_ms, lines[1].text.as_str()), (2500, ""), "nobody sings for a while");
        assert_eq!((lines[2].text.as_str(), lines[2].words.len()), ("go", 0), "those are not its words");
        assert_eq!(lines.len(), 4);
        assert_eq!(parse_worded("nothing: here"), None);
        assert_eq!(parse_worded("lines:\n- text: go\n  start_ms: 5\n  end_ms: 9"), None, "no word is timed");
        assert_eq!(yaml_text(r#" "a \"b\"" "#).as_deref(), Some("a \"b\""));
        assert_eq!(yaml_text(" |-"), None);
    }

    #[test]
    fn a_version_timed_word_by_word_comes_first() {
        let text = Some("[00:01.00]it's late");
        let by_line = record("Paper Boats", "The Rooftops", 200.0, text);
        let by_word = Record { lyricsfile: Some(WORDS.into()), ..record("Paper Boats", "The Rooftops", 201.0, text) };
        let best = choose(&[by_line, by_word], "Paper Boats", "The Rooftops", 200_000).expect("found");
        assert!(best.has_words());
    }

    #[test]
    fn an_instrumental_says_so() {
        let silent = Record { plain_lyrics: None, instrumental: true, ..record("A", "B", 200.0, None) };
        assert!(silent.lyrics(200_000).is_some_and(|lyrics| lyrics.instrumental));
    }

    #[test]
    fn translations_come_back_line_for_line() {
        let answer: Value = serde_json::from_str(
            r#"[[["Bonjour\n","Good morning\n"],["Le train est en retard","The train is late"]],null,"en"]"#,
        )
        .expect("reads");
        let (lines, source) = read_translation(&answer, 2).expect("translated");
        assert_eq!((lines[1].as_str(), source.as_str()), ("Le train est en retard", "en"));
        assert!(read_translation(&answer, 3).is_err(), "lines would be under the wrong ones");
        assert!(read_translation(&Value::Null, 1).is_err());
        assert!(same_language("zh-TW", "zh-CN"));
        assert!(!same_language("en", "fr"));
    }

    #[test]
    fn long_lyrics_are_sent_in_several_times() {
        let lines = vec!["x".repeat(1_000); 8];
        let parts = chunks(&lines);
        assert_eq!(parts.iter().map(|part| part.len()).collect::<Vec<_>>(), [3, 3, 2]);
        assert!(chunks(&[]).is_empty());
    }

    /// Run by hand: asks the real services. Prints counts only.
    #[test]
    #[ignore = "needs the network"]
    fn the_services_answer() {
        tauri::async_runtime::block_on(async {
            let song = TrackQuery { duration_ms: 259_000, ..track("Oasis - Wonderwall (Official Video)", "OasisVEVO") };
            let lyrics = look_up(&song).await.expect("answers").expect("found");
            let worded = lyrics.lines.iter().filter(|line| !line.words.is_empty()).count();
            println!("synced: {}, lines: {}, with words: {worded}", lyrics.synced, lyrics.lines.len());
            assert!(lyrics.synced && worded > 10);
            let made_up: Vec<String> = ["The train is late", "", "See you tonight"].map(String::from).to_vec();
            let french = translate_lines(&made_up, "fr").await.expect("answers").expect("translated");
            println!("{french:?}");
            assert_eq!((french.len(), french[1].as_str()), (3, ""));
            assert_eq!(translate_lines(&made_up, "en").await, Ok(None));
            let nothing = look_up(&track("Zzqqxx Vvwwkk", "Nobody At All Qqxx")).await.expect("answers");
            assert_eq!(nothing, None);
        });
    }
}
