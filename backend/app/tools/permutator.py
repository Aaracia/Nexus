import unicodedata
import re

def clean_name(text: str) -> str:
    """Enlève les accents et met en minuscules."""
    text = unicodedata.normalize('NFD', text).encode('ascii', 'ignore').decode('utf-8')
    return text.lower().strip()

def generate_username_permutations(target: str) -> list[dict]:
    """
    Génère des permutations intelligentes pour un prénom et nom.
    Ex: "John Doe" -> johndoe, john.doe, jdoe, etc.
    Retourne une liste de dictionnaires avec 'value' et un score de 'weight' pour pondérer la confiance.
    """
    clean = clean_name(target)
    parts = re.split(r'[\s\-_]+', clean)
    
    if len(parts) < 2:
        return [{"value": clean, "weight": 1.0}]
    
    # On suppose premier = prénom, dernier = nom
    first = parts[0]
    last = parts[-1]
    f_char = first[0] if first else ""
    l_char = last[0] if last else ""

    # Modèles de base avec poids (1.0 = très spécifique, 0.4 = très générique)
    bases = [
        {"value": f"{first}.{last}", "weight": 1.0},
        {"value": f"{first}_{last}", "weight": 0.95},
        {"value": f"{first}{last}", "weight": 0.9},
        {"value": f"{last}{first}", "weight": 0.85},
    ]

    # Déduplication en gardant le poids le plus fort
    unique_results = {}
    for item in bases:
        val = item["value"]
        if val not in unique_results or item["weight"] > unique_results[val]:
            unique_results[val] = item["weight"]
            
    return [{"value": k, "weight": v} for k, v in unique_results.items()]

def generate_email_permutations(target: str) -> list[str]:
    """
    Génère des adresses emails probables à partir d'un nom de personne.
    """
    clean = clean_name(target)
    parts = re.split(r'[\s\-_]+', clean)
    
    if len(parts) < 2:
        return []
        
    first = parts[0]
    last = parts[-1]
    f_char = first[0] if first else ""
    
    # Modèles de base pour emails
    prefixes = [
        f"{first}.{last}",
        f"{first}{last}",
        f"{f_char}{last}",
        f"{first}{last[0] if last else ''}",
    ]
    
    domains = ["gmail.com", "hotmail.fr", "hotmail.com", "yahoo.fr", "live.fr", "outlook.com", "orange.fr"]
    
    results = []
    for prefix in prefixes:
        for domain in domains:
            results.append(f"{prefix}@{domain}")
            
    return results
