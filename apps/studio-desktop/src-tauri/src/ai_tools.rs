//! Convert a provider's proposed function call to the existing Studio JSON
//! envelope. Only the editor can validate targets, grant access and apply edits.
use crate::ai::{Provider, LIMIT};
use serde_json::{json, Value};
use std::collections::BTreeSet;

const NAME: &str = "koxora";
const INVALID: &str = "unsupportedTool";
const MAX_ACTIONS: usize = 32;
const OPERATIONS: [&str; 21] = [
    "createProject",
    "tool",
    "renameProject",
    "renameDocument",
    "renamePage",
    "newDocument",
    "newPage",
    "duplicatePage",
    "deleteProject",
    "deleteDocument",
    "deletePage",
    "deleteShape",
    "diagram",
    "shape",
    "connect",
    "move",
    "label",
    "cell",
    "color",
    "stack",
    "tidy",
];

// Keep the schema compact. The system prompt supplies per-operation fields,
// project examples and binding rules. Answers to ordinary questions remain text.
pub fn attach(provider: Provider, body: &mut Value, workspace: bool) {
    let ops = if workspace {
        &OPERATIONS[..]
    } else {
        &OPERATIONS[..2]
    };
    let mut fields = json!({
        "op":{"type":"string","enum":ops},
        "title":{"type":"string"},
        "name":{"type":"string"},
        "documents":{"type":"array","items":{"type":"object"}}
    });
    if workspace {
        for field in [
            "page", "id", "kind", "text", "label", "from", "to", "fill", "stroke", "position",
            "format",
        ] {
            fields[field] = json!({"type":"string"});
        }
        for field in ["x", "y", "dx", "dy", "row", "column"] {
            fields[field] = json!({"type":"number"});
        }
        for field in ["layers", "shapes", "connections"] {
            fields[field] = json!({"type":"array","items":{"type":"object"}});
        }
    }
    let parameters = json!({
        "type":"object", "required":["actions"], "additionalProperties":false,
        "properties":{"actions":{
            "type":"array", "minItems":1, "maxItems":MAX_ACTIONS,
            "items":{"type":"object", "required":["op"], "properties":fields, "additionalProperties":false}
        }}
    });
    let description = "Propose Studio edits in one ordered batch. Use only the exact fields for each op. Never mix a call with prose.";
    body["tools"] = if provider == Provider::Anthropic {
        json!([{"name":NAME, "description":description, "input_schema":parameters}])
    } else {
        json!([{"type":"function", "function":{"name":NAME, "description":description, "parameters":parameters}}])
    };
    if provider == Provider::OpenAI {
        body["parallel_tool_calls"] = json!(false);
    }
}

// serde_json keeps the last duplicate key. Check original bytes before any
// re-serialization, including the individual stream frames. serde_json still
// validates the grammar. Strings and keys can contain escaped delimiters.
pub fn check_json(raw: &[u8]) -> Result<(), &'static str> {
    let mut maps = Vec::new();
    let mut at = 0;
    while let Some(&byte) = raw.get(at) {
        match byte {
            b'{' => maps.push(BTreeSet::new()),
            b'}' => {
                maps.pop().ok_or(INVALID)?;
            }
            b'"' => {
                let start = at;
                at = string_end(raw, at)?;
                let next = raw[at..].iter().find(|c| !c.is_ascii_whitespace());
                if next == Some(&b':') {
                    let key: String =
                        serde_json::from_slice(&raw[start..at]).map_err(|_| INVALID)?;
                    if !maps.last_mut().ok_or(INVALID)?.insert(key) {
                        return Err(INVALID);
                    }
                }
                continue;
            }
            _ => {}
        }
        at += 1;
    }
    Ok(())
}

fn string_end(raw: &[u8], mut at: usize) -> Result<usize, &'static str> {
    at += 1;
    while let Some(&byte) = raw.get(at) {
        match byte {
            b'"' => return Ok(at + 1),
            b'\\' => at += 2,
            _ => at += 1,
        }
    }
    Err(INVALID)
}

// For object-valued arguments a provider JSON number could already have
// rounded by the time Studio reads it. Compare values without expanding large
// exponents, matching the editor's strict decimal validation.
fn decimal(token: &str) -> Option<(bool, String, i64)> {
    let (mantissa, power) = token.split_once(['e', 'E']).unwrap_or((token, "0"));
    let digits = mantissa.replace(['-', '.'], "");
    let significant = digits.trim_end_matches('0');
    if significant.is_empty() {
        return Some((false, String::new(), 0));
    }
    let fraction = mantissa.split_once('.').map_or(0, |(_, tail)| tail.len());
    let exponent = i64::from(power.parse::<i32>().ok()?)
        + (digits.len() - significant.len()) as i64
        - fraction as i64;
    Some((
        mantissa.starts_with('-'),
        significant.trim_start_matches('0').to_owned(),
        exponent,
    ))
}

pub fn check_numbers(raw: &[u8]) -> Result<(), &'static str> {
    let mut at = 0;
    while let Some(&byte) = raw.get(at) {
        match byte {
            b'"' => at = string_end(raw, at)?,
            b'-' | b'0'..=b'9' => {
                let start = at;
                while matches!(
                    raw.get(at),
                    Some(b'+' | b'-' | b'.' | b'e' | b'E' | b'0'..=b'9')
                ) {
                    at += 1;
                }
                let token = &raw[start..at];
                let number: serde_json::Number =
                    serde_json::from_slice(token).map_err(|_| INVALID)?;
                let original = std::str::from_utf8(token).map_err(|_| INVALID)?;
                if decimal(original).ok_or(INVALID)?
                    != decimal(&number.to_string()).ok_or(INVALID)?
                {
                    return Err(INVALID);
                }
            }
            _ => at += 1,
        }
    }
    Ok(())
}

fn complete(reason: &Value, accepted: &[&str]) -> Result<(), &'static str> {
    match reason
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        value if accepted.contains(&value) => Ok(()),
        "length" | "max_tokens" | "max_output_tokens" => Err("truncated"),
        "model_context_window_exceeded" | "context_length_exceeded" | "context_window_exceeded" => {
            Err("contextLimit")
        }
        "content_filter" | "refusal" => Err("refused"),
        _ => Err("incomplete"),
    }
}

fn blank(value: &Value) -> bool {
    value.is_null() || value.as_str().is_some_and(|s| s.trim().is_empty())
}

fn calls(message: &Value) -> bool {
    !message["tool_calls"].is_null() && !message["tool_calls"].as_array().is_some_and(Vec::is_empty)
}

fn arguments(message: &Value) -> Result<&Value, &'static str> {
    if !blank(&message["refusal"]) {
        return Err("refused");
    }
    let content = &message["content"];
    if message.get("role").is_some_and(|role| role != "assistant")
        || !message["function_call"].is_null()
        || !(blank(content) || content.as_array().is_some_and(Vec::is_empty))
    {
        return Err(INVALID);
    }
    let [call] = message["tool_calls"].as_array().ok_or(INVALID)?.as_slice() else {
        return Err(INVALID);
    };
    if call.get("type").is_some_and(|kind| kind != "function") || call["function"]["name"] != NAME {
        return Err(INVALID);
    }
    Ok(&call["function"]["arguments"])
}

fn anthropic(response: &Value) -> Result<Option<&Value>, &'static str> {
    let Some(blocks) = response["content"].as_array() else {
        return Ok(None);
    };
    if !blocks.iter().any(|b| b["type"] == "tool_use") {
        return Ok(None);
    }
    if response.get("role").is_some_and(|role| role != "assistant") {
        return Err(INVALID);
    }
    complete(&response["stop_reason"], &["tool_use"])?;
    let mut input = None;
    for block in blocks {
        match block["type"].as_str() {
            Some("tool_use") if block["name"] == NAME && input.is_none() => {
                input = Some(&block["input"])
            }
            Some("thinking" | "redacted_thinking") => {}
            Some("text") if block["text"].as_str().is_some_and(|t| t.trim().is_empty()) => {}
            Some("refusal" | "content_filter") => return Err("refused"),
            _ => return Err(INVALID),
        }
    }
    Ok(input)
}

fn envelope(value: &Value) -> Result<(), &'static str> {
    let actions = value["actions"].as_array().ok_or(INVALID)?;
    if value.as_object().ok_or(INVALID)?.len() != 1 || !(1..=MAX_ACTIONS).contains(&actions.len()) {
        return Err(INVALID);
    }
    for action in actions {
        let op = action["op"].as_str().ok_or(INVALID)?;
        if !OPERATIONS.contains(&op)
            || (actions.len() > 1 && matches!(op, "tool" | "createProject" | "deleteProject"))
        {
            return Err(INVALID);
        }
    }
    Ok(())
}

/// Only one confirmed client call can become a proposal. Never dispatch a
/// function, send a result to the provider, or select a subset of a reply.
pub fn normalize(
    provider: Provider,
    response: &mut Value,
    raw: &[u8],
) -> Result<bool, &'static str> {
    check_json(raw)?;
    let input = match provider {
        Provider::Compatible | Provider::OpenAI => {
            let Some(choices) = response["choices"].as_array() else {
                return Ok(false);
            };
            if !choices.iter().any(|choice| calls(&choice["message"])) {
                return Ok(false);
            }
            let [choice] = choices.as_slice() else {
                return Err(INVALID);
            };
            if choice.get("index").is_some_and(|index| index != 0) {
                return Err(INVALID);
            }
            complete(&choice["finish_reason"], &["tool_calls", "stop"])?;
            if let Some(reason) = choice.get("native_finish_reason") {
                complete(
                    reason,
                    &["tool_calls", "tool_use", "stop", "end_turn", "completed"],
                )?;
            }
            arguments(&choice["message"])?
        }
        Provider::Ollama => {
            if !calls(&response["message"]) {
                return Ok(false);
            }
            if response["done"] != true {
                return Err("incomplete");
            }
            complete(&response["done_reason"], &["stop", "tool_calls"])?;
            arguments(&response["message"])?
        }
        Provider::Anthropic => {
            let Some(input) = anthropic(response)? else {
                return Ok(false);
            };
            input
        }
    };
    let text = if let Some(text) = input
        .as_str()
        .filter(|_| matches!(provider, Provider::OpenAI | Provider::Compatible))
    {
        // Preserve the original argument text for the editor's numeric checks.
        check_json(text.as_bytes())?;
        envelope(&serde_json::from_str(text).map_err(|_| INVALID)?)?;
        text.to_owned()
    } else {
        check_numbers(raw)?;
        envelope(input)?;
        input.to_string()
    };
    if text.len() > LIMIT {
        return Err("response");
    }
    match provider {
        Provider::OpenAI | Provider::Compatible => {
            let choice = &mut response["choices"][0];
            choice["finish_reason"] = json!("stop");
            choice
                .as_object_mut()
                .ok_or(INVALID)?
                .remove("native_finish_reason");
            let message = &mut choice["message"];
            message.as_object_mut().ok_or(INVALID)?.remove("tool_calls");
            message["content"] = Value::String(text);
        }
        Provider::Anthropic => {
            response["stop_reason"] = json!("end_turn");
            response["content"] = json!([{"type":"text","text":text}]);
        }
        Provider::Ollama => {
            response["done_reason"] = json!("stop");
            response["message"] = json!({"role":"assistant","content":text});
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Value {
        json!({"actions":[
            {"op":"newPage","page":"p2","title":"Floor \"A\""},
            {"op":"move","page":"p1","id":"n1","dx":-3.5,"dy":0},
            {"op":"color","page":"p1","id":"n1","fill":"#cfe4ff","stroke":"#006699"},
            {"op":"color","page":"p1","id":"c1","stroke":"#006699"}
        ]})
    }

    fn openai(input: Value) -> Value {
        json!({"choices":[{"finish_reason":"tool_calls","native_finish_reason":"STOP",
            "message":{"role":"assistant","content":null,"tool_calls":[{"id":"a","type":"function",
                "function":{"name":"koxora","arguments":input}}]}}],"usage":{"total_tokens":47}})
    }

    fn parse(provider: Provider, mut value: Value) -> Result<Value, &'static str> {
        let raw = value.to_string();
        assert!(normalize(provider, &mut value, raw.as_bytes())?);
        Ok(value)
    }

    #[test]
    fn advertise_one_tool_and_limit_operations_when_no_pages_are_shared() {
        for provider in [
            Provider::Compatible,
            Provider::OpenAI,
            Provider::Ollama,
            Provider::Anthropic,
        ] {
            for shared in [true, false] {
                let mut body = json!({});
                attach(provider, &mut body, shared);
                assert!(body.to_string().len() <= 1536);
                let tools = body["tools"].as_array().unwrap();
                assert_eq!(tools.len(), 1);
                let params = if provider == Provider::Anthropic {
                    assert_eq!(tools[0]["name"], NAME);
                    &tools[0]["input_schema"]
                } else {
                    assert_eq!(tools[0]["function"]["name"], NAME);
                    &tools[0]["function"]["parameters"]
                };
                let actions = &params["properties"]["actions"];
                let fields = &actions["items"]["properties"];
                assert_eq!(actions["maxItems"], 32);
                if shared {
                    assert_eq!(fields["op"]["enum"].as_array().unwrap().len(), 21);
                    assert_eq!(fields["page"]["type"], "string");
                    assert_eq!(fields["fill"]["type"], "string");
                    assert_eq!(fields["stroke"]["type"], "string");
                    assert_eq!(fields["x"]["type"], "number");
                    assert_eq!(fields["shapes"]["type"], "array");
                } else {
                    assert_eq!(fields["op"]["enum"], json!(["createProject", "tool"]));
                    assert!(fields.get("page").is_none());
                    assert!(fields.get("stroke").is_none());
                }
            }
        }
    }

    #[test]
    fn preserve_exact_chat_arguments_and_usage_without_selecting_a_subset() {
        let source = r#"{"actions":[{"op":"move","page":"p1","id":"n1","dx":1.0000000000000000001,"dy":1}]}"#;
        for provider in [Provider::Compatible, Provider::OpenAI] {
            for text in [sample().to_string(), source.to_owned()] {
                let value = parse(provider, openai(json!(text))).unwrap();
                let choice = &value["choices"][0];
                assert_eq!(choice["message"]["content"], text);
                assert_eq!(choice["finish_reason"], "stop");
                assert!(choice.get("native_finish_reason").is_none());
                assert!(choice["message"].get("tool_calls").is_none());
                assert_eq!(value["usage"]["total_tokens"], 47);
            }
        }
    }

    #[test]
    fn parse_native_object_inputs_and_leave_ordinary_prose_alone() {
        let anthropic = json!({"stop_reason":"tool_use","content":[
            {"type":"thinking","thinking":"private"},
            {"type":"tool_use","id":"a","name":"koxora","input":sample()}
        ]});
        let result = parse(Provider::Anthropic, anthropic.clone()).unwrap();
        assert_eq!(
            result["content"],
            json!([{"type":"text","text":sample().to_string()}])
        );
        assert_eq!(result["stop_reason"], "end_turn");
        let mut mixed = anthropic;
        mixed["content"][0] = json!({"type":"text","text":"Example only"});
        assert_eq!(parse(Provider::Anthropic, mixed), Err(INVALID));
        let message = json!({"tool_calls":[{"function":{"name":"koxora","arguments":sample()}}]});
        let mut ollama = json!({"done":true,"done_reason":"stop","message":message});
        let result = parse(Provider::Ollama, ollama.clone()).unwrap();
        assert_eq!(result["message"]["content"], sample().to_string());
        ollama["done"] = json!(false);
        assert_eq!(parse(Provider::Ollama, ollama), Err("incomplete"));
        let mut prose =
            json!({"choices":[{"message":{"content":"Ready."},"finish_reason":"stop"}]});
        let original = prose.clone();
        assert_eq!(
            normalize(
                Provider::Compatible,
                &mut prose,
                original.to_string().as_bytes()
            ),
            Ok(false)
        );
        assert_eq!(prose, original);
    }

    #[test]
    fn interrupted_or_ambiguous_calls_never_become_text_proposals() {
        let reply = openai(json!(sample().to_string()));
        for key in ["finish_reason", "native_finish_reason"] {
            for (reason, error) in [
                (json!("length"), "truncated"),
                (json!("content_filter"), "refused"),
                (json!("cancelled"), "incomplete"),
                (json!("unknown"), "incomplete"),
                (Value::Null, "incomplete"),
            ] {
                let mut value = reply.clone();
                value["choices"][0][key] = reason;
                assert_eq!(parse(Provider::Compatible, value), Err(error));
            }
        }
        let mut parallel = reply.clone();
        let calls = parallel["choices"][0]["message"]["tool_calls"]
            .as_array_mut()
            .unwrap();
        calls.push(calls[0].clone());
        assert_eq!(parse(Provider::Compatible, parallel), Err(INVALID));
        for (path, replacement) in [
            ("/message/content", json!("Example only")),
            ("/message/role", json!("user")),
            ("/message/tool_calls/0/function/name", json!("another_tool")),
            ("/message/tool_calls/0/type", json!("server_tool_use")),
            ("/message/tool_calls/0/function/arguments", json!("{")),
        ] {
            let mut value = reply.clone();
            *value["choices"][0].pointer_mut(path).unwrap() = replacement;
            assert_eq!(parse(Provider::Compatible, value), Err(INVALID));
        }
    }

    #[test]
    fn reject_invalid_batches_and_precision_loss_before_round_tripping() {
        let large = vec![json!({"op":"tidy","page":"p1"}); 33];
        for input in [
            json!({"actions":[]}),
            json!({"actions":large}),
            json!({"actions":[{"op":"tidy","page":"p1"},{"op":"unknown"}]}),
            json!({"actions":[{"op":"tidy","page":"p1"},{"op":"deleteProject","page":"p2"}]}),
            json!({"actions":[{"op":"tool","name":"fit"}],"extra":true}),
        ] {
            assert_eq!(
                parse(Provider::Compatible, openai(json!(input.to_string()))),
                Err(INVALID)
            );
        }
        let duplicate = r#"{"actions":[{"op":"newPage","\u006fp":"deletePage","page":"p1"}]}"#;
        assert_eq!(
            parse(Provider::OpenAI, openai(json!(duplicate))),
            Err(INVALID)
        );
        let raw = br#"{"type":"tool_use","input":{"text":"a\"b", "x":2,"x":1}}"#;
        assert_eq!(check_json(raw), Err(INVALID));
        assert_eq!(check_numbers(br#"{"x":1.00000000000000001}"#), Err(INVALID));
        assert_eq!(check_numbers(br#"{"x":1e-9999}"#), Err(INVALID));
        assert_eq!(
            check_numbers(br#"[-2.25,2e+2,-0.00,10.000,"1e-9999"]"#),
            Ok(())
        );
    }
}
