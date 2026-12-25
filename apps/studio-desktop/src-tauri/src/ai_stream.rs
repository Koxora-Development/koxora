//! Decode only the chat protocols that Studio requests. Text deltas are for
//! display. Only the final provider-shaped response enters action validation.
use crate::ai::{Provider, LIMIT};
use crate::ai_tools::{check_json, check_numbers};
use serde_json::{json, Value};

type Result<T> = std::result::Result<T, &'static str>;

// Streaming can repeat headers and model names on every token. Bound that
// overhead separately from a single frame and the assembled answer.
const WIRE_LIMIT: usize = 32 * 1024 * 1024;
const FRAME_LIMIT: usize = LIMIT * 2;

pub struct Decoder {
    provider: Provider,
    received: usize,
    line: Vec<u8>,
    data: Vec<u8>,
    error_event: bool,
    error: Option<Value>,
    done: bool,
    model: Value,
    usage: Value,
    stop: Value,
    native: Option<Value>,
    text: String,
    summary: String,
    calls: Vec<Value>,
    // A single native call can contain a whole batch of Studio operations.
    arguments: String,
    // Anthropic content blocks are sequential, including private blocks.
    started: bool,
    index: u64,
    block: Option<Block>,
}

enum Block {
    Text,
    Private,
    Tool(Value, String),
}

fn append(text: &mut String, value: &Value, limit: usize) -> Result<()> {
    let delta = value.as_str().ok_or("response")?;
    if delta.len() > limit - text.len() {
        return Err("response");
    }
    text.push_str(delta);
    Ok(())
}

fn check_message(message: &Value) -> Result<()> {
    if !message.is_object() || (!message["role"].is_null() && message["role"] != "assistant") {
        return Err("response");
    }
    if !message["refusal"].is_null() && message["refusal"] != "" {
        return Err("refused");
    }
    if !message["function_call"].is_null() {
        return Err("unsupportedTool");
    }
    Ok(())
}

fn empty_delta(value: &Value) -> bool {
    let Some(fields) = value.as_object() else {
        return false;
    };
    fields.iter().all(|(key, part)| {
        part.is_null()
            || match key.as_str() {
                "role" => part == "assistant",
                "content" => part == "",
                "tool_calls" => part.as_array().is_some_and(Vec::is_empty),
                _ => false,
            }
    })
}

impl Decoder {
    pub fn new(provider: Provider) -> Self {
        Self {
            provider,
            received: 0,
            line: Vec::new(),
            data: Vec::new(),
            error_event: false,
            error: None,
            done: false,
            model: Value::Null,
            usage: Value::Null,
            stop: Value::Null,
            native: None,
            text: String::new(),
            summary: String::new(),
            calls: Vec::new(),
            arguments: String::new(),
            started: false,
            index: 0,
            block: None,
        }
    }

    fn has_call(&self) -> bool {
        !self.calls.is_empty() || matches!(self.block, Some(Block::Tool(..)))
    }

    // An empty delta marks the first native call, never a provider heartbeat
    // or private reasoning. No arguments are forwarded through this channel.
    pub fn push(&mut self, bytes: &[u8], mut emit: impl FnMut(&str)) -> Result<()> {
        if bytes.len() > WIRE_LIMIT - self.received {
            return Err("response");
        }
        self.received += bytes.len();
        // A byte chunk can split a line, a UTF-8 code point or even CRLF.
        for part in bytes.split_inclusive(|b| *b == b'\n') {
            if self.error.is_some() {
                break;
            }
            if part.len() > FRAME_LIMIT - self.line.len() {
                return Err("response");
            }
            self.line.extend_from_slice(part);
            if self.line.last() == Some(&b'\n') {
                self.line.pop();
                if self.line.last() == Some(&b'\r') {
                    self.line.pop();
                }
                let before = self.text.len();
                let had_call = self.has_call();
                self.line()?;
                self.line.clear();
                if !had_call && self.has_call() {
                    emit("");
                }
                if self.text.len() > before {
                    emit(&self.text[before..]);
                }
            }
        }
        Ok(())
    }

    fn line(&mut self) -> Result<()> {
        if self.provider == Provider::Ollama {
            if !self.line.is_empty() {
                let raw = std::mem::take(&mut self.line);
                self.frame(&raw)?;
            }
        } else if self.line.is_empty() {
            if !self.data.is_empty() {
                let raw = std::mem::take(&mut self.data);
                self.frame(&raw)?;
            }
            if self.error_event && self.error.is_none() {
                return Err("response");
            }
            self.error_event = false;
        } else if let Some(data) = self.line.strip_prefix(b"data:") {
            let data = data.strip_prefix(b" ").unwrap_or(data);
            if self.data.len() + data.len() + 1 > FRAME_LIMIT {
                return Err("response");
            }
            self.data.extend_from_slice(data);
            self.data.push(b'\n');
        } else if let Some(name) = self.line.strip_prefix(b"event:") {
            self.error_event |= name.trim_ascii() == b"error";
        } else if !self.line.starts_with(b":")
            && !self.line.starts_with(b"id:")
            && !self.line.starts_with(b"retry:")
        {
            return Err("response");
        }
        Ok(())
    }

    fn frame(&mut self, raw: &[u8]) -> Result<()> {
        if self.done {
            return Err("response");
        }
        if raw.trim_ascii() == b"[DONE]"
            && matches!(self.provider, Provider::OpenAI | Provider::Compatible)
        {
            self.done = true;
            return Ok(());
        }
        check_json(raw)?;
        let frame: Value = serde_json::from_slice(raw).map_err(|_| "response")?;
        let failed = |error: &Value| !error.is_null() && error != false && error != "";
        if failed(&frame["error"]) || failed(&frame["choices"][0]["error"]) {
            // Return the provider's error through the regular diagnostic filter.
            self.error = Some(frame);
            return Ok(());
        }
        if self.error_event || frame["type"] == "error" {
            return Err("response");
        }
        if !frame["model"].is_null()
            && self.provider != Provider::Anthropic
            && (self.stop.is_null() || self.model.is_null())
        {
            self.model = frame["model"].clone();
        }
        match self.provider {
            Provider::OpenAI | Provider::Compatible => self.completion(&frame),
            Provider::Anthropic => self.anthropic(&frame),
            Provider::Ollama => self.ollama(&frame, raw),
        }
    }

    fn completion(&mut self, frame: &Value) -> Result<()> {
        if frame["usage"].is_object() {
            self.usage = frame["usage"].clone();
        }
        let choices = frame["choices"].as_array().ok_or("response")?;
        if choices.is_empty() && frame["usage"].is_object() {
            return Ok(()); // A final usage-only event can follow finish_reason.
        }
        let [choice] = choices.as_slice() else {
            return Err("response");
        };
        if !choice["message"].is_null() || choice.get("index").is_some_and(|v| v != 0) {
            return Err("response");
        }
        if !self.stop.is_null() {
            // OpenRouter may send token counts with a placeholder choice after
            // the actual finish. Never replace that finish or reopen the turn.
            if frame["usage"].is_object() && self.accounting_only(choice) {
                return Ok(());
            }
            return Err("response");
        }
        if let Some(reason) = choice
            .get("native_finish_reason")
            .filter(|value| !value.is_null() || !choice["finish_reason"].is_null())
        {
            if self.native.as_ref().is_some_and(|prior| prior != reason) {
                return Err("response");
            }
            self.native = Some(reason.clone());
        }
        self.stop = choice["finish_reason"].clone();
        let delta = &choice["delta"];
        if delta.is_null() && !self.stop.is_null() {
            return Ok(());
        }
        check_message(delta)?;
        if !delta["content"].is_null() {
            append(&mut self.text, &delta["content"], LIMIT)?;
        }
        if !delta["reasoning_summary"].is_null() {
            append(&mut self.summary, &delta["reasoning_summary"], 8192)?;
        }
        if !delta["tool_calls"].is_null() {
            match delta["tool_calls"]
                .as_array()
                .ok_or("unsupportedTool")?
                .as_slice()
            {
                [] => {}
                [call] => self.function(call)?,
                _ => return Err("unsupportedTool"),
            }
        }
        Ok(())
    }

    fn accounting_only(&self, choice: &Value) -> bool {
        let Some(fields) = choice.as_object() else {
            return false;
        };
        fields.iter().all(|(key, value)| {
            value.is_null()
                || match key.as_str() {
                    "index" => value == 0,
                    "finish_reason" => value == &self.stop,
                    "native_finish_reason" => Some(value) == self.native.as_ref(),
                    "delta" => empty_delta(value),
                    _ => false,
                }
        })
    }

    fn function(&mut self, call: &Value) -> Result<()> {
        let function = &call["function"];
        if call["index"] != 0
            || !function.is_object()
            || (!call["type"].is_null() && call["type"] != "function")
        {
            return Err("unsupportedTool");
        }
        if let Some(existing) = self.calls.first() {
            if (!call["id"].is_null() && call["id"] != existing["id"])
                || (!function["name"].is_null() && function["name"] != existing["function"]["name"])
            {
                return Err("unsupportedTool");
            }
        } else {
            if !function["name"].is_string() {
                return Err("unsupportedTool");
            }
            let mut first = json!({"type":"function","function":{"name":function["name"]}});
            if !call["id"].is_null() {
                first["id"] = call["id"].clone();
            }
            self.calls.push(first);
        }
        if !function["arguments"].is_null() {
            append(&mut self.arguments, &function["arguments"], LIMIT)?;
        }
        Ok(())
    }

    fn ollama(&mut self, frame: &Value, raw: &[u8]) -> Result<()> {
        self.done = frame["done"].as_bool().ok_or("response")?;
        let message = &frame["message"];
        if !message.is_null() || !self.done {
            check_message(message)?;
        }
        if !message["content"].is_null() {
            append(&mut self.text, &message["content"], LIMIT)?;
        }
        if !message["tool_calls"].is_null() {
            let calls = message["tool_calls"].as_array().ok_or("unsupportedTool")?;
            if self.calls.len() + calls.len() > 1 {
                return Err("unsupportedTool");
            }
            check_numbers(raw)?;
            self.calls.extend_from_slice(calls);
        }
        if self.done {
            self.stop = frame["done_reason"].clone();
            self.usage = json!({"prompt_eval_count":frame["prompt_eval_count"], "eval_count":frame["eval_count"]});
        } else if !frame["done_reason"].is_null() {
            return Err("response");
        }
        Ok(())
    }

    fn anthropic(&mut self, frame: &Value) -> Result<()> {
        let kind = frame["type"].as_str().ok_or("response")?;
        if kind == "ping" {
            return Ok(());
        }
        if !self.started {
            if kind != "message_start" {
                return Err("response");
            }
            let message = &frame["message"];
            check_message(message)?;
            if !message["stop_reason"].is_null()
                || message
                    .get("content")
                    .is_some_and(|content| !content.as_array().is_some_and(Vec::is_empty))
            {
                return Err("response");
            }
            self.model = message["model"].clone();
            if message["usage"].is_object() {
                self.usage = message["usage"].clone();
            }
            self.started = true;
            return Ok(());
        }
        if kind == "message_stop" && self.block.is_none() {
            self.done = true;
            return Ok(());
        }
        if !self.stop.is_null() {
            return Err("response");
        }
        if kind == "message_delta" && self.block.is_none() {
            self.stop = frame["delta"]["stop_reason"].clone();
            for key in [
                "input_tokens",
                "output_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
            ] {
                if let Some(value) = frame["usage"].get(key) {
                    self.usage[key] = value.clone();
                }
            }
            return Ok(());
        }
        if frame["index"] != self.index {
            return Err("response");
        }
        let delta = &frame["delta"];
        match kind {
            "content_block_start" if self.block.is_none() => {
                let block = &frame["content_block"];
                self.block = Some(match block["type"].as_str() {
                    Some("text") => {
                        append(&mut self.text, &block["text"], LIMIT)?;
                        Block::Text
                    }
                    Some("thinking" | "redacted_thinking") => Block::Private,
                    Some("tool_use") if self.calls.is_empty() && block["input"] == json!({}) => {
                        Block::Tool(block.clone(), String::new())
                    }
                    Some("refusal") => return Err("refused"),
                    _ => return Err("unsupportedTool"),
                });
            }
            "content_block_delta" => match (self.block.as_mut(), delta["type"].as_str()) {
                (Some(Block::Text), Some("text_delta")) => {
                    append(&mut self.text, &delta["text"], LIMIT)?
                }
                (Some(Block::Private), Some("thinking_delta" | "signature_delta")) => {}
                (Some(Block::Tool(_, input)), Some("input_json_delta")) => {
                    append(input, &delta["partial_json"], LIMIT)?
                }
                _ => return Err("response"),
            },
            "content_block_stop" => {
                if let Block::Tool(mut block, input) = self.block.take().ok_or("response")? {
                    if !input.is_empty() {
                        check_json(input.as_bytes())?;
                        check_numbers(input.as_bytes())?;
                        block["input"] =
                            serde_json::from_str(&input).map_err(|_| "unsupportedTool")?;
                    }
                    self.calls.push(block);
                }
                self.index += 1;
            }
            _ => return Err("response"),
        }
        Ok(())
    }

    pub fn finish(mut self) -> Result<Vec<u8>> {
        if self.provider == Provider::Ollama && self.error.is_none() && !self.line.is_empty() {
            self.line()?;
        }
        if let Some(error) = self.error {
            return serde_json::to_vec(&error).map_err(|_| "response");
        }
        // A complete-looking JSON prefix cannot authorize any edit. Require
        // both the wire terminator and a stop reason. The reply validator
        // still checks explicit stop reasons, including native interruptions.
        let complete = self.done
            && self.stop.is_string()
            && self.data.is_empty()
            && (self.provider == Provider::Ollama || self.line.is_empty())
            && !self.error_event;
        if !complete {
            if self.text.is_empty() {
                return Err("incomplete");
            }
            self.stop = json!("interrupted");
            self.calls.clear();
        }
        let response = match self.provider {
            Provider::OpenAI | Provider::Compatible => {
                if let Some(call) = self.calls.first_mut() {
                    call["function"]["arguments"] = Value::String(self.arguments);
                }
                let mut value = json!({"model":self.model,"usage":self.usage,"choices":[{
                    "message":{"content":self.text,"tool_calls":self.calls,"reasoning_summary":self.summary},
                    "finish_reason":self.stop
                }]});
                if let Some(reason) = self.native {
                    value["choices"][0]["native_finish_reason"] = reason;
                }
                value
            }
            Provider::Anthropic => {
                if !self.text.is_empty() {
                    self.calls
                        .insert(0, json!({"type":"text","text":self.text}));
                }
                json!({"model":self.model,"usage":self.usage,"content":self.calls,"stop_reason":self.stop})
            }
            Provider::Ollama => {
                let mut value = json!({"model":self.model,"done_reason":self.stop,
                    "message":{"content":self.text,"tool_calls":self.calls},
                    "eval_count":self.usage["eval_count"],"prompt_eval_count":self.usage["prompt_eval_count"]
                });
                if complete {
                    value["done"] = json!(true);
                }
                value
            }
        };
        let bytes = serde_json::to_vec(&response).map_err(|_| "response")?;
        if bytes.len() > FRAME_LIMIT {
            return Err("response");
        }
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(provider: Provider, body: &str) -> Result<(Value, Vec<String>)> {
        let mut decoder = Decoder::new(provider);
        let mut shown = vec![];
        for bytes in body.as_bytes().chunks(3) {
            decoder.push(bytes, |delta| shown.push(delta.to_owned()))?;
        }
        Ok((serde_json::from_slice(&decoder.finish()?).unwrap(), shown))
    }

    fn data(value: Value) -> String {
        format!("data: {value}\n\n")
    }

    fn delta(value: Value, stop: Value) -> String {
        data(json!({"choices":[{"index":0,"delta":value,"finish_reason":stop}]}))
    }

    const DONE: &str = "data: [DONE]\n\n";

    fn accounting(choice: Value) -> String {
        data(json!({
            "model":"openrouter/free",
            "choices":[choice],
            "usage":{"prompt_tokens":15,"completion_tokens":9,"total_tokens":24}
        }))
    }

    fn empty_choice() -> Value {
        json!({"index":0,"delta":{"role":"assistant","content":""},
            "finish_reason":null,"native_finish_reason":null,"logprobs":null})
    }

    #[test]
    fn openrouter_usage_after_stop_keeps_the_reply_model_and_counts() {
        let text = data(json!({"model":"example/routed","choices":[{
            "index":0,"delta":{"role":"assistant","content":"Hello"},"finish_reason":null
        }]}));
        let mut stop = empty_choice();
        stop["finish_reason"] = json!("stop");
        stop["native_finish_reason"] = json!("completed");
        let end = data(json!({"model":"example/routed","choices":[stop]}));
        for choice in [empty_choice(), stop, json!({"index":0,"delta":{}})] {
            let wire = text.clone() + &end + &accounting(choice) + DONE;
            let (body, shown) = decode(Provider::Compatible, &wire).unwrap();
            assert_eq!(shown, ["Hello"]);
            assert_eq!(body["model"], "example/routed");
            assert_eq!(body["choices"][0]["message"]["content"], "Hello");
            assert_eq!(body["choices"][0]["finish_reason"], "stop");
            assert_eq!(body["choices"][0]["native_finish_reason"], "completed");
            assert_eq!(body["usage"]["completion_tokens"], 9);
        }
    }

    #[test]
    fn token_counts_cannot_turn_a_truncated_answer_into_a_success() {
        let text = delta(json!({"content":"partial"}), json!("length"));
        let wire = text.clone() + &accounting(empty_choice()) + DONE;
        let (body, _) = decode(Provider::Compatible, &wire).unwrap();
        assert_eq!(body["choices"][0]["finish_reason"], "length");
        let wire = text + &accounting(json!({"delta":{},"finish_reason":"stop"})) + DONE;
        assert_eq!(decode(Provider::Compatible, &wire), Err("response"));
    }

    #[test]
    fn openrouter_usage_after_a_tool_call_never_confirms_or_changes_the_action() {
        let proposal = json!({"actions":[{"op":"newPage","title":"Network","page":"p1"}]});
        let call = delta(
            json!({"tool_calls":[{"id":"call-1","index":0,"type":"function",
            "function":{"name":"koxora","arguments":proposal.to_string()}}]}),
            Value::Null,
        );
        let mut stop = empty_choice();
        stop["finish_reason"] = json!("tool_calls");
        stop["native_finish_reason"] = json!("STOP");
        let end = data(json!({"choices":[stop]}));
        let prefix = call.clone() + &end;
        for choice in [empty_choice(), stop] {
            let wire = prefix.clone() + &accounting(choice);
            assert_eq!(decode(Provider::Compatible, &wire), Err("incomplete"));
            let (mut body, shown) = decode(Provider::Compatible, &(wire + DONE)).unwrap();
            assert_eq!(shown, [""]);
            let raw = serde_json::to_vec(&body).unwrap();
            assert!(crate::ai_tools::normalize(Provider::Compatible, &mut body, &raw).unwrap());
            assert_eq!(
                body["choices"][0]["message"]["content"],
                proposal.to_string()
            );
        }
        let missing_stop = call + &accounting(empty_choice()) + DONE;
        assert_eq!(
            decode(Provider::Compatible, &missing_stop),
            Err("incomplete")
        );
        for patch in [
            json!({"index":1}),
            json!({"finish_reason":"stop"}),
            json!({"native_finish_reason":"length"}),
            json!({"message":{"content":"more"}}),
            json!({"delta":{"role":"user","content":""}}),
            json!({"delta":{"content":"more"}}),
            json!({"delta":{"tool_calls":[{"index":0}]}}),
            json!({"delta":{"refusal":"No"}}),
            json!({"delta":{"function_call":{"name":"other"}}}),
        ] {
            let mut choice = empty_choice();
            choice
                .as_object_mut()
                .unwrap()
                .extend(patch.as_object().unwrap().clone());
            let wire = prefix.clone() + &accounting(choice) + DONE;
            assert!(decode(Provider::Compatible, &wire).is_err());
        }
    }

    #[test]
    fn displays_only_public_text_as_soon_as_sse_events_complete() {
        let mut decoder = Decoder::new(Provider::Compatible);
        let mut shown = vec![];
        let start = concat!(
            ": OPENROUTER PROCESSING\r\n\r\n",
            "data: {\"model\":\"org/model:free\",\r\n",
            "data: \"choices\":[{\"delta\":{\"reasoning\":\"secret\",\"content\":\"Grüße\"}}]}\r\n\r\n"
        );
        for byte in start.as_bytes() {
            decoder
                .push(&[*byte], |s| shown.push(s.to_owned()))
                .unwrap();
        }
        assert_eq!(shown, ["Grüße"]);
        let wire = data(
            json!({"choices":[{"delta":{"content":" 🌍","reasoning_summary":"Overview"},"finish_reason":"stop","native_finish_reason":"length"}]}),
        ) + &data(
            json!({"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":9,"completion_tokens_details":{"reasoning_tokens":8}}}),
        ) + DONE;
        decoder
            .push(wire.as_bytes(), |s| shown.push(s.to_owned()))
            .unwrap();
        assert_eq!(shown, ["Grüße", " 🌍"]);
        let body: Value = serde_json::from_slice(&decoder.finish().unwrap()).unwrap();
        assert_eq!(body["model"], "org/model:free");
        assert_eq!(body["choices"][0]["message"]["content"], "Grüße 🌍");
        assert_eq!(
            body["choices"][0]["message"]["reasoning_summary"],
            "Overview"
        );
        assert_eq!(body["choices"][0]["native_finish_reason"], "length");
        assert_eq!(
            body["usage"]["completion_tokens_details"]["reasoning_tokens"],
            8
        );
        assert!(!body.to_string().contains("secret"));
    }

    #[test]
    fn assembles_one_confirmed_native_batch_without_displaying_arguments() {
        let proposal = json!({"actions":[{"op":"newPage","title":"A","page":"p1"}]});
        let full = proposal.to_string();
        let (prefix, suffix) = full.split_at(18);
        let start = delta(
            json!({"tool_calls":[
                {"index":0,"id":"a","type":"function","function":{"name":"koxora","arguments":prefix}}
            ]}),
            Value::Null,
        );
        let end = delta(
            json!({"tool_calls":[
                {"index":0,"function":{"arguments":suffix}}
            ]}),
            json!("tool_calls"),
        );
        let wire = start.clone() + &end;
        assert_eq!(decode(Provider::OpenAI, &wire), Err("incomplete"));
        let (mut body, shown) = decode(Provider::OpenAI, &(wire + DONE)).unwrap();
        assert_eq!(shown, [""]);
        assert_eq!(
            body["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"],
            full
        );
        let raw = serde_json::to_vec(&body).unwrap();
        assert!(crate::ai_tools::normalize(Provider::OpenAI, &mut body, &raw).unwrap());
        assert_eq!(body["choices"][0]["message"]["content"], full);
        for call in [
            json!({"index":0,"id":"changed","function":{"arguments":"7}"}}),
            json!({"index":0,"function":{"name":"replaced","arguments":"}"}}),
            json!({"index":1,"function":{"name":"koxora","arguments":"{}"}}),
            json!({"index":77,"function":{"name":"new","arguments":"{}"}}),
        ] {
            let wire =
                start.clone() + &delta(json!({"tool_calls":[call]}), json!("tool_calls")) + DONE;
            assert!(decode(Provider::OpenAI, &wire).is_err());
        }
    }

    #[test]
    fn missing_reason_or_truncated_sse_keeps_only_interrupted_text() {
        let text = json!({"content":"{\"actions\":[]}"});
        let stop = delta(text.clone(), json!("stop"));
        for wire in [
            stop.clone(),
            stop.clone() + "data: [DONE]\n",
            stop.clone() + DONE + "data: {",
            delta(text.clone(), Value::Null) + DONE,
        ] {
            let (body, shown) = decode(Provider::OpenAI, &wire).unwrap();
            assert_eq!(shown, ["{\"actions\":[]}"]);
            assert_eq!(body["choices"][0]["finish_reason"], "interrupted");
        }
        assert!(decode(Provider::OpenAI, &(stop.clone() + &stop + DONE)).is_err());
        assert!(decode(Provider::OpenAI, &(stop + DONE + DONE)).is_err());
    }

    #[test]
    fn midstream_provider_errors_replace_every_proposed_action() {
        for error in [
            json!({"error":{"code":408,"message":"Slow"}}),
            json!({"choices":[{"error":{"code":429,"message":"Busy"},"finish_reason":"error"}]}),
        ] {
            let wire = delta(json!({"content":"{\"actions\":[]}"}), Value::Null)
                + &data(error.clone())
                + DONE;
            let (body, shown) = decode(Provider::Compatible, &wire).unwrap();
            assert_eq!(shown, ["{\"actions\":[]}"]);
            assert_eq!(body, error);
        }
        let refusal = delta(json!({"refusal":"No"}), json!("stop")) + DONE;
        assert_eq!(decode(Provider::Compatible, &refusal), Err("refused"));
    }

    #[test]
    fn ollama_collects_counts_and_tool_calls_but_omits_thinking() {
        let call = json!({"function":{"name":"sample","arguments":{"value":15}}});
        let part = json!({"model":"local","message":{"thinking":"secret","content":"Hi","tool_calls":[call]},"done":false});
        let end = json!({"done":true,"done_reason":"stop","eval_count":10,"prompt_eval_count":22});
        let (body, shown) = decode(Provider::Ollama, &format!("{part}\r\n{end}")).unwrap();
        assert_eq!(shown, ["", "Hi"]);
        assert_eq!(body["message"]["tool_calls"][0], call);
        assert_eq!(body["prompt_eval_count"], 22);
        assert_eq!(body["model"], "local");
        assert!(!body.to_string().contains("secret"));
        for suffix in ["", r#"{"done":true}"#] {
            let (body, _) = decode(Provider::Ollama, &format!("{part}\n{suffix}")).unwrap();
            assert_eq!(body["done_reason"], "interrupted");
            assert_eq!(body["message"]["tool_calls"], json!([]));
        }
    }

    #[test]
    fn anthropic_combines_usage_and_ignores_private_blocks() {
        let mut wire = String::new();
        for event in [
            json!({"type":"message_start","message":{"model":"claude","usage":{"input_tokens":8,"cache_read_input_tokens":9,"output_tokens":1}}}),
            json!({"type":"ping"}),
            json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"secret"}}),
            json!({"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"secret"}}),
            json!({"type":"content_block_stop","index":0}),
            json!({"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}),
            json!({"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello"}}),
            json!({"type":"content_block_stop","index":1}),
            json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}),
        ] {
            wire += &format!(
                "event: {}\ndata: {event}\n\n",
                event["type"].as_str().unwrap()
            );
        }
        let (partial, _) = decode(Provider::Anthropic, &wire).unwrap();
        assert_eq!(partial["stop_reason"], "interrupted");
        wire += &data(json!({"type":"message_stop"}));
        let (body, shown) = decode(Provider::Anthropic, &wire).unwrap();
        assert_eq!(shown, ["Hello"]);
        assert_eq!(body["model"], "claude");
        assert_eq!(body["content"][0]["text"], "Hello");
        assert_eq!(body["stop_reason"], "end_turn");
        assert_eq!(
            body["usage"],
            json!({"input_tokens":8,"cache_read_input_tokens":9,"output_tokens":3})
        );
        assert!(!body.to_string().contains("secret"));
    }

    #[test]
    fn anthropic_tool_arguments_require_a_closed_block_and_valid_json() {
        let start = data(json!({"type":"message_start","message":{"model":"claude"}}))
            + &data(
                json!({"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"a","name":"call","input":{}}}),
            );
        let fragment = |s: &str| {
            data(
                json!({"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":s}}),
            )
        };
        let stop = data(json!({"type":"content_block_stop","index":0}));
        let end = data(json!({"type":"message_delta","delta":{"stop_reason":"tool_use"}}))
            + &data(json!({"type":"message_stop"}));
        let valid = start.clone() + &fragment("{\"x\":") + &fragment("2}");
        let (body, shown) = decode(Provider::Anthropic, &(valid.clone() + &stop + &end)).unwrap();
        assert_eq!(shown, [""]);
        assert_eq!(body["content"][0]["input"], json!({"x":2}));
        assert!(decode(Provider::Anthropic, &(valid + &end)).is_err());
        for malformed in ["{\"x\":", "{\"x\":1,\"x\":2}"] {
            assert!(decode(
                Provider::Anthropic,
                &(start.clone() + &fragment(malformed) + &stop + &end)
            )
            .is_err());
        }
    }

    #[test]
    fn refuses_contradictory_roles_and_duplicate_fields_before_display() {
        for (provider, wire) in [
            (Provider::OpenAI,delta(json!({"role":"user","content":"Hi"}),json!("stop")) + DONE),
            (Provider::Anthropic,data(json!({"type":"message_start","message":{"role":"user"}}))),
            (Provider::Ollama,r#"{"done":true,"message":{"role":"system","content":"Hi"}}"#.to_owned()),
            (Provider::Ollama,r#"{"done":true,"message":{"tool_calls":[{"function":{"arguments":{"a":1,"a":2}}}]}}"#.to_owned()),
            (Provider::Ollama,r#"{"done":true,"message":{"tool_calls":[{"function":{"arguments":{"a":0.123456789012345678912}}}]}}"#.to_owned()),
        ] {
            assert!(decode(provider,&wire).is_err());
        }
    }

    #[test]
    fn bounds_partial_lines_frames_and_total_public_text() {
        let mut decoder = Decoder::new(Provider::Compatible);
        assert!(decoder.push(&vec![b'a'; FRAME_LIMIT + 1], |_| {}).is_err());
        let mut decoder = Decoder::new(Provider::OpenAI);
        let part = delta(json!({"content":"x".repeat(LIMIT/2)}), Value::Null);
        decoder.push(part.as_bytes(), |_| {}).unwrap();
        decoder.push(part.as_bytes(), |_| {}).unwrap();
        assert!(decoder.push(part.as_bytes(), |_| {}).is_err());
        let mut decoder = Decoder::new(Provider::Anthropic);
        decoder.received = WIRE_LIMIT;
        assert!(decoder.push(b":", |_| {}).is_err());
    }
}
